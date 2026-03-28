const path = require("path");
const { existsSync, readdirSync } = require("fs");
const { spawn } = require("child_process");
const {
  configureQueueRuntime,
  setQueueFiles,
  startQueue,
  getQueueState,
} = require("../services/dashboardQueue");

const workspaceRoot = path.join(__dirname, "..", "..");
const pythonRoot = path.join(workspaceRoot, "python");
const dashboardEntry = path.join(pythonRoot, "dashboard_start.py");

function findCommonFFmpegBin() {
  const localAppData = process.env.LOCALAPPDATA;
  const candidateDirectories = [];

  if (localAppData) {
    candidateDirectories.push(
      path.join(localAppData, "Microsoft", "WinGet", "Packages"),
      path.join(localAppData, "Programs"),
    );
  }

  if (process.env.ProgramFiles) {
    candidateDirectories.push(path.join(process.env.ProgramFiles, "FFmpeg", "bin"));
  }

  for (const candidate of candidateDirectories) {
    if (!candidate || !existsSync(candidate)) {
      continue;
    }

    const directFfmpeg = path.join(candidate, "ffmpeg.exe");
    const directFfprobe = path.join(candidate, "ffprobe.exe");
    if (existsSync(directFfmpeg) && existsSync(directFfprobe)) {
      return candidate;
    }

    try {
      const entries = readdirSync(candidate, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.toLowerCase().includes("ffmpeg")) {
          continue;
        }

        const nestedBin = path.join(candidate, entry.name, "bin");
        if (
          existsSync(path.join(nestedBin, "ffmpeg.exe")) &&
          existsSync(path.join(nestedBin, "ffprobe.exe"))
        ) {
          return nestedBin;
        }

        try {
          const nestedEntries = readdirSync(path.join(candidate, entry.name), { withFileTypes: true });
          for (const nestedEntry of nestedEntries) {
            if (!nestedEntry.isDirectory()) {
              continue;
            }

            const deepBin = path.join(candidate, entry.name, nestedEntry.name, "bin");
            if (
              existsSync(path.join(deepBin, "ffmpeg.exe")) &&
              existsSync(path.join(deepBin, "ffprobe.exe"))
            ) {
              return deepBin;
            }
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  return null;
}

function createPythonRuntimeEnv() {
  const env = {
    ...process.env,
    PYTHONIOENCODING: "utf-8",
    PYTHONUTF8: "1",
  };

  const ffmpegBin = findCommonFFmpegBin();
  if (ffmpegBin) {
    env.PATH = env.PATH ? `${ffmpegBin};${env.PATH}` : ffmpegBin;
    env.FFMPEG_BIN = ffmpegBin;
  }

  return env;
}

function resolveDevPythonCommand() {
  const venvPython = path.join(pythonRoot, ".venv", "Scripts", "python.exe");

  if (existsSync(venvPython)) {
    return venvPython;
  }

  if (process.env.PYTHON_EXECUTABLE && existsSync(process.env.PYTHON_EXECUTABLE)) {
    return process.env.PYTHON_EXECUTABLE;
  }

  return "python";
}

function createPythonBridge() {
  const pythonCommand = resolveDevPythonCommand();
  const env = createPythonRuntimeEnv();
  const py = spawn(pythonCommand, ["-u", "-X", "utf8", dashboardEntry], {
    cwd: workspaceRoot,
    stdio: ["pipe", "pipe", "pipe"],
    env,
  });

  let ready = false;
  let outBuf = "";
  const pending = new Map();

  py.stdout.on("data", (chunk) => {
    outBuf += chunk.toString("utf8");
    let idx = -1;
    while ((idx = outBuf.indexOf("\n")) >= 0) {
      const line = outBuf.slice(0, idx).trim();
      outBuf = outBuf.slice(idx + 1);
      if (!line) {
        continue;
      }

      const parsed = JSON.parse(line);
      const resolver = pending.get(parsed.id);
      if (resolver) {
        pending.delete(parsed.id);
        resolver(parsed.result);
      }
    }
  });

  py.stderr.on("data", (chunk) => {
    process.stderr.write(chunk.toString("utf8"));
  });

  py.on("spawn", () => {
    ready = true;
  });

  py.on("exit", () => {
    ready = false;
    for (const [, resolve] of pending) {
      resolve([false, "python_exit", null]);
    }
    pending.clear();
  });

  const callPython = (action, payload) =>
    new Promise((resolve) => {
      if (!ready) {
        resolve([false, "python_not_ready", null]);
        return;
      }

      const id = Math.random().toString(36).slice(2);
      pending.set(id, resolve);
      py.stdin.write(JSON.stringify({ id, action, payload }) + "\n");
    });

  const stop = async () => {
    try {
      py.kill();
    } catch (_) {}
  };

  const waitUntilReady = async (timeoutMs = 10000) => {
    const startedAt = Date.now();

    while (!ready && Date.now() - startedAt < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    if (!ready) {
      throw new Error("python_bridge_not_ready");
    }
  };

  return { callPython, stop, waitUntilReady };
}

async function waitForQueueCompletion(timeoutMs = 900000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const state = getQueueState();
    const processing = state.files.some((file) => file.processStatus === "processing");
    const queued = state.files.some((file) => file.processStatus === "queued");

    if (!processing && !queued) {
      return state;
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error("dashboard_queue_timeout");
}

async function main() {
  const samplePath = process.argv[2];

  if (!samplePath) {
    throw new Error("usage: node verifyParallelDashboardRuntime.js <sample-video-path>");
  }

  const bridge = createPythonBridge();

  try {
    await bridge.waitUntilReady();

    configureQueueRuntime({
      runnerMode: "python",
      invokePython: bridge.callPython,
    });

    const file = {
      id: "parallel-runtime-sample-1",
      path: samplePath,
      name: path.basename(samplePath),
      extension: path.extname(samplePath),
      sizeBytes: 0,
      modifiedAt: new Date().toISOString(),
      duration: "00:00",
      resolution: "unknown",
      processStatus: "idle",
    };

    setQueueFiles([file]);

    startQueue(
      [file.id],
      {
        audioMode: "현상 유지",
        upscaleTarget: "4K",
        frameInterpolationEnabled: false,
        upscaleEngineMode: "AI 전용",
        interpolationEngineMode: "AI 전용",
        frameTarget: "30",
        extension: "MKV",
        codec: "AV1",
        previewInterval: "1",
        parallelProcessMode: "병렬 복수 처리",
        parallelSegmentCount: "2구간",
        resolvedOutputDirectory: path.join(workspaceRoot, "Upscaling-done"),
        appDirectory: pythonRoot,
      },
      () => {},
    );

    const finalState = await waitForQueueCompletion();
    console.log(
      JSON.stringify(
        {
          currentStageLabel: finalState.currentStageLabel,
          overallProgress: finalState.overallProgress,
          currentIssue: finalState.currentIssue,
          stageRuntimeMetrics: finalState.stageRuntimeMetrics,
          files: finalState.files.map((item) => ({
            id: item.id,
            name: item.name,
            processStatus: item.processStatus,
          })),
          stageDetails: finalState.stageDetails,
          preview: finalState.preview,
        },
        null,
        2,
      ),
    );
  } finally {
    await bridge.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
