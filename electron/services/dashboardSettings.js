const path = require("path");
const fs = require("fs/promises");

const SETTINGS_FILE_NAME = "dashboard-project.json";

const DEFAULT_DASHBOARD_SETTINGS = {
  outputDirectory: null,
  lastSourceDirectory: null,
  residentModelCount: 0,
  audioMode: "현상 유지",
  upscaleTarget: "1440p",
  frameInterpolationEnabled: false,
  upscaleEngineMode: "AI 전용",
  interpolationEngineMode: "AI 전용",
  parallelProcessMode: "통짜 처리",
  parallelSegmentCount: "2구간",
  frameTarget: "60",
  extension: "MKV",
  codec: "AV1",
  previewInterval: "10",
};

function getConfigDirectoryPath(app) {
  if (app.isPackaged) {
    return path.join(path.dirname(process.execPath), "config");
  }

  return path.join(app.getAppPath(), "config");
}

function getSettingsFilePath(app) {
  return path.join(getConfigDirectoryPath(app), SETTINGS_FILE_NAME);
}

function getDefaultOutputDirectory(app) {
  const baseDirectory = app.isPackaged ? path.dirname(process.execPath) : app.getAppPath();
  return path.join(baseDirectory, "Upscaling-done");
}

async function loadDashboardSettings(app) {
  const settingsFilePath = getSettingsFilePath(app);

  try {
    const raw = await fs.readFile(settingsFilePath, "utf8");
    const parsed = JSON.parse(raw);

    return {
      ...DEFAULT_DASHBOARD_SETTINGS,
      outputDirectory:
        typeof parsed.outputDirectory === "string" && parsed.outputDirectory.trim()
          ? parsed.outputDirectory.trim()
          : null,
      lastSourceDirectory:
        typeof parsed.lastSourceDirectory === "string" && parsed.lastSourceDirectory.trim()
          ? parsed.lastSourceDirectory.trim()
          : null,
      residentModelCount:
        Number.isInteger(parsed.residentModelCount) && parsed.residentModelCount >= 0 && parsed.residentModelCount <= 5
          ? parsed.residentModelCount
          : DEFAULT_DASHBOARD_SETTINGS.residentModelCount,
      audioMode:
        typeof parsed.audioMode === "string" && parsed.audioMode.trim()
          ? parsed.audioMode.trim()
          : DEFAULT_DASHBOARD_SETTINGS.audioMode,
      upscaleTarget:
        typeof parsed.upscaleTarget === "string" && parsed.upscaleTarget.trim()
          ? parsed.upscaleTarget.trim()
          : DEFAULT_DASHBOARD_SETTINGS.upscaleTarget,
      frameInterpolationEnabled: Boolean(parsed.frameInterpolationEnabled),
      upscaleEngineMode:
        typeof parsed.upscaleEngineMode === "string" && parsed.upscaleEngineMode.trim()
          ? parsed.upscaleEngineMode.trim()
          : DEFAULT_DASHBOARD_SETTINGS.upscaleEngineMode,
      interpolationEngineMode:
        typeof parsed.interpolationEngineMode === "string" && parsed.interpolationEngineMode.trim()
          ? parsed.interpolationEngineMode.trim()
          : DEFAULT_DASHBOARD_SETTINGS.interpolationEngineMode,
      parallelProcessMode:
        typeof parsed.parallelProcessMode === "string" && parsed.parallelProcessMode.trim()
          ? parsed.parallelProcessMode.trim()
          : DEFAULT_DASHBOARD_SETTINGS.parallelProcessMode,
      parallelSegmentCount:
        typeof parsed.parallelSegmentCount === "string" && parsed.parallelSegmentCount.trim()
          ? parsed.parallelSegmentCount.trim()
          : DEFAULT_DASHBOARD_SETTINGS.parallelSegmentCount,
      frameTarget:
        typeof parsed.frameTarget === "string" && parsed.frameTarget.trim()
          ? parsed.frameTarget.trim()
          : DEFAULT_DASHBOARD_SETTINGS.frameTarget,
      extension:
        typeof parsed.extension === "string" && parsed.extension.trim()
          ? parsed.extension.trim()
          : DEFAULT_DASHBOARD_SETTINGS.extension,
      codec:
        typeof parsed.codec === "string" && parsed.codec.trim()
          ? parsed.codec.trim()
          : DEFAULT_DASHBOARD_SETTINGS.codec,
      previewInterval:
        typeof parsed.previewInterval === "string" && parsed.previewInterval.trim()
          ? parsed.previewInterval.trim()
          : DEFAULT_DASHBOARD_SETTINGS.previewInterval,
    };
  } catch (error) {
    if (error && error.code === "ENOENT") {
      await fs.mkdir(getConfigDirectoryPath(app), { recursive: true });
      await fs.writeFile(settingsFilePath, JSON.stringify(DEFAULT_DASHBOARD_SETTINGS, null, 2), "utf8");
      return { ...DEFAULT_DASHBOARD_SETTINGS };
    }

    throw error;
  }
}

async function saveDashboardSettings(app, partialSettings = {}) {
  const current = await loadDashboardSettings(app);
  const nextSettings = {
    ...current,
    ...partialSettings,
  };

  const normalized = {
    ...DEFAULT_DASHBOARD_SETTINGS,
    outputDirectory:
      typeof nextSettings.outputDirectory === "string" && nextSettings.outputDirectory.trim()
        ? nextSettings.outputDirectory.trim()
        : null,
    lastSourceDirectory:
      typeof nextSettings.lastSourceDirectory === "string" && nextSettings.lastSourceDirectory.trim()
        ? nextSettings.lastSourceDirectory.trim()
        : null,
    residentModelCount:
      Number.isInteger(nextSettings.residentModelCount) &&
      nextSettings.residentModelCount >= 0 &&
      nextSettings.residentModelCount <= 5
        ? nextSettings.residentModelCount
        : DEFAULT_DASHBOARD_SETTINGS.residentModelCount,
    audioMode:
      typeof nextSettings.audioMode === "string" && nextSettings.audioMode.trim()
        ? nextSettings.audioMode.trim()
        : DEFAULT_DASHBOARD_SETTINGS.audioMode,
    upscaleTarget:
      typeof nextSettings.upscaleTarget === "string" && nextSettings.upscaleTarget.trim()
        ? nextSettings.upscaleTarget.trim()
        : DEFAULT_DASHBOARD_SETTINGS.upscaleTarget,
    frameInterpolationEnabled: Boolean(nextSettings.frameInterpolationEnabled),
    upscaleEngineMode:
      typeof nextSettings.upscaleEngineMode === "string" && nextSettings.upscaleEngineMode.trim()
        ? nextSettings.upscaleEngineMode.trim()
        : DEFAULT_DASHBOARD_SETTINGS.upscaleEngineMode,
    interpolationEngineMode:
      typeof nextSettings.interpolationEngineMode === "string" && nextSettings.interpolationEngineMode.trim()
        ? nextSettings.interpolationEngineMode.trim()
        : DEFAULT_DASHBOARD_SETTINGS.interpolationEngineMode,
    parallelProcessMode:
      typeof nextSettings.parallelProcessMode === "string" && nextSettings.parallelProcessMode.trim()
        ? nextSettings.parallelProcessMode.trim()
        : DEFAULT_DASHBOARD_SETTINGS.parallelProcessMode,
    parallelSegmentCount:
      typeof nextSettings.parallelSegmentCount === "string" && nextSettings.parallelSegmentCount.trim()
        ? nextSettings.parallelSegmentCount.trim()
        : DEFAULT_DASHBOARD_SETTINGS.parallelSegmentCount,
    frameTarget:
      typeof nextSettings.frameTarget === "string" && nextSettings.frameTarget.trim()
        ? nextSettings.frameTarget.trim()
        : DEFAULT_DASHBOARD_SETTINGS.frameTarget,
    extension:
      typeof nextSettings.extension === "string" && nextSettings.extension.trim()
        ? nextSettings.extension.trim()
        : DEFAULT_DASHBOARD_SETTINGS.extension,
    codec:
      typeof nextSettings.codec === "string" && nextSettings.codec.trim()
        ? nextSettings.codec.trim()
        : DEFAULT_DASHBOARD_SETTINGS.codec,
    previewInterval:
      typeof nextSettings.previewInterval === "string" && nextSettings.previewInterval.trim()
        ? nextSettings.previewInterval.trim()
        : DEFAULT_DASHBOARD_SETTINGS.previewInterval,
  };

  const currentSerialized = JSON.stringify(current);
  const nextSerialized = JSON.stringify(normalized);

  if (currentSerialized === nextSerialized) {
    return normalized;
  }

  await fs.mkdir(getConfigDirectoryPath(app), { recursive: true });
  await fs.writeFile(getSettingsFilePath(app), JSON.stringify(normalized, null, 2), "utf8");

  return normalized;
}

async function getDashboardSettingsState(app) {
  const settings = await loadDashboardSettings(app);
  const resolvedOutputDirectory = settings.outputDirectory ?? getDefaultOutputDirectory(app);

  return {
    ...settings,
    resolvedOutputDirectory,
    usesDefaultOutputDirectory: !settings.outputDirectory,
  };
}

module.exports = {
  DEFAULT_DASHBOARD_SETTINGS,
  getDefaultOutputDirectory,
  getDashboardSettingsState,
  loadDashboardSettings,
  saveDashboardSettings,
};
