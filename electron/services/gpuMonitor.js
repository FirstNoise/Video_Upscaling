const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { existsSync } = require("fs");

const SAMPLE_RETENTION_MS = 8000;
const MAX_SAMPLES = 8;
const sampleHistory = [];

function discoverNvidiaSmiPath() {
  const direct = process.env.PATH
    ?.split(path.delimiter)
    .map((entry) => path.join(entry, "nvidia-smi.exe"))
    .find((candidate) => existsSync(candidate));

  if (direct) {
    return direct;
  }

  const candidateRoots = [
    process.env["ProgramFiles"],
    process.env["ProgramW6432"],
    process.env["ProgramFiles(x86)"],
  ].filter(Boolean);

  for (const root of candidateRoots) {
    const candidate = path.join(root, "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe");
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return "nvidia-smi";
}

function queryNvidiaSmi(executablePath) {
  return new Promise((resolve, reject) => {
    execFile(
      executablePath,
      [
        "--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu",
        "--format=csv,noheader,nounits",
      ],
      { windowsHide: true, timeout: 4000 },
      (error, stdout) => {
        if (error || !stdout) {
          reject(error ?? new Error("gpu_status_unavailable"));
          return;
        }

        resolve(stdout);
      },
    );
  });
}

function toNumber(value) {
  const parsed = Number(String(value ?? "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function updateSampleHistory(sample) {
  const now = Date.now();
  sampleHistory.push({ ...sample, capturedAt: now });

  while (sampleHistory.length > MAX_SAMPLES) {
    sampleHistory.shift();
  }

  while (sampleHistory.length && now - sampleHistory[0].capturedAt > SAMPLE_RETENTION_MS) {
    sampleHistory.shift();
  }
}

function average(values) {
  const finiteValues = values.filter((value) => Number.isFinite(value));
  if (!finiteValues.length) {
    return null;
  }

  return finiteValues.reduce((sum, value) => sum + value, 0) / finiteValues.length;
}

function buildStatusFromRow(row) {
  const [name, usedRaw, totalRaw, utilizationRaw, temperatureRaw] = row.split(",").map((entry) => entry.trim());
  const usedMb = toNumber(usedRaw);
  const totalMb = toNumber(totalRaw);
  const utilizationPercent = toNumber(utilizationRaw);
  const temperatureC = toNumber(temperatureRaw);

  if (!usedMb || !totalMb) {
    return null;
  }

  updateSampleHistory({
    usedMb,
    utilizationPercent,
    temperatureC,
  });

  const averagedUsedMb = average(sampleHistory.map((sample) => sample.usedMb));
  const averagedUtilizationPercent = average(sampleHistory.map((sample) => sample.utilizationPercent));
  const averagedTemperatureC = average(sampleHistory.map((sample) => sample.temperatureC));
  const normalizedUsedMb = averagedUsedMb != null ? averagedUsedMb : usedMb;
  const normalizedUtilizationPercent =
    averagedUtilizationPercent != null ? averagedUtilizationPercent : utilizationPercent;
  const normalizedTemperatureC = averagedTemperatureC != null ? averagedTemperatureC : temperatureC;

  const safeLimitMb = Math.min(totalMb, 10 * 1024);
  const remainingSafeMb = Math.max(safeLimitMb - normalizedUsedMb, 0);
  const usedPercentOfSafe =
    safeLimitMb > 0 ? Math.min((normalizedUsedMb / safeLimitMb) * 100, 100) : 0;

  let tone = "emerald";
  let label = "안정적";
  if (usedPercentOfSafe >= 92) {
    tone = "rose";
    label = "임계";
  } else if (usedPercentOfSafe >= 78) {
    tone = "amber";
    label = "주의";
  }

  return {
    available: true,
    provider: "nvidia-smi",
    gpuName: name || os.hostname(),
    usageMb: Math.round(normalizedUsedMb),
    totalMb,
    safeLimitMb,
    safeRemainingMb: remainingSafeMb,
    usagePercentOfSafe: Math.round(usedPercentOfSafe),
    utilizationPercent:
      normalizedUtilizationPercent != null ? Math.round(normalizedUtilizationPercent) : null,
    temperatureC: normalizedTemperatureC != null ? Math.round(normalizedTemperatureC) : null,
    statusTone: tone,
    statusLabel: label,
    updatedAt: new Date().toISOString(),
  };
}

async function getGpuStatus() {
  try {
    const executablePath = discoverNvidiaSmiPath();
    const stdout = await queryNvidiaSmi(executablePath);
    const firstRow = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);

    if (!firstRow) {
      throw new Error("gpu_status_empty");
    }

    const status = buildStatusFromRow(firstRow);
    if (!status) {
      throw new Error("gpu_status_parse_failed");
    }

    return status;
  } catch (_) {
    return {
      available: false,
      provider: "unavailable",
      gpuName: "GPU 정보를 확인할 수 없습니다.",
      usageMb: null,
      totalMb: null,
      safeLimitMb: 10 * 1024,
      safeRemainingMb: null,
      usagePercentOfSafe: 0,
      utilizationPercent: null,
      temperatureC: null,
      statusTone: "slate",
      statusLabel: "확인 불가",
      updatedAt: new Date().toISOString(),
    };
  }
}

module.exports = {
  getGpuStatus,
};
