const path = require("path");
const { scanVideoFolder } = require("../services/videoScanner");
const { getGpuStatus } = require("../services/gpuMonitor");
const {
  cancelQueue,
  configureQueueRuntime,
  getQueueState,
  pauseQueue,
  resumeQueue,
  setQueueFiles,
  startQueue,
} = require("../services/dashboardQueue");
const {
  getDashboardSettingsState,
  saveDashboardSettings,
} = require("../services/dashboardSettings");

function registerDashboardIPC({ app, ipcMain, dialog, getMainWindow, invokePython }) {
  configureQueueRuntime({
    runnerMode: "python",
    invokePython,
  });

  const emitQueueState = (state = getQueueState()) => {
    const mainWindow = typeof getMainWindow === "function" ? getMainWindow() : null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("dashboard:queue-state-changed", state);
    }
  };

  const resolvePythonAppDirectory = () =>
    app.isPackaged ? path.join(process.resourcesPath, "python") : path.join(app.getAppPath(), "python");

  const syncResidentModelPool = async (residentModelCount) => {
    if (typeof invokePython !== "function") {
      return;
    }

    const pythonAppDirectory = resolvePythonAppDirectory();
    await invokePython("dashboard_set_resident_model_count", {
      count: residentModelCount,
      model_name: "realesr-animevideov3",
      real_esrgan_root: path.join(pythonAppDirectory, "vendor", "Real-ESRGAN"),
    });
  };

  ipcMain.handle("dashboard:load-settings", async () => {
    return getDashboardSettingsState(app);
  });

  ipcMain.handle("dashboard:get-queue-state", async () => {
    return getQueueState();
  });

  ipcMain.handle("dashboard:get-gpu-status", async () => {
    return getGpuStatus();
  });

  ipcMain.handle("dashboard:save-settings", async (_event, payload = {}) => {
    await saveDashboardSettings(app, payload);
    const state = await getDashboardSettingsState(app);
    await syncResidentModelPool(state.residentModelCount);
    const mainWindow = typeof getMainWindow === "function" ? getMainWindow() : null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("dashboard:settings-changed", state);
    }

    return state;
  });

  ipcMain.handle("dashboard:scan-folder", async (_event, folderPath) => {
    if (typeof folderPath !== "string" || !folderPath.trim()) {
      return {
        ok: false,
        error: "invalid_folder_path",
        folderPath: null,
        files: [],
      };
    }

    try {
      const result = await scanVideoFolder(folderPath);
      setQueueFiles(result.files);
      emitQueueState();
      await saveDashboardSettings(app, { lastSourceDirectory: result.folderPath });

      return {
        ok: true,
        error: null,
        ...result,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "scan_folder_failed",
        folderPath,
        files: [],
      };
    }
  });

  ipcMain.handle("dashboard:pick-video-folder", async () => {
    const settings = await getDashboardSettingsState(app);
    const defaultPath = settings.lastSourceDirectory || undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: "작업할 영상 폴더 선택",
      defaultPath,
      properties: ["openDirectory"],
    });

    if (canceled || filePaths.length === 0) {
      return {
        ok: false,
        canceled: true,
        error: null,
        folderPath: null,
        files: [],
      };
    }

    try {
      const result = await scanVideoFolder(filePaths[0]);
      setQueueFiles(result.files);
      emitQueueState();
      await saveDashboardSettings(app, { lastSourceDirectory: result.folderPath });

      return {
        ok: true,
        canceled: false,
        error: null,
        ...result,
      };
    } catch (error) {
      return {
        ok: false,
        canceled: false,
        error: error instanceof Error ? error.message : "scan_folder_failed",
        folderPath: filePaths[0],
        files: [],
      };
    }
  });

  ipcMain.handle("dashboard:start-queue", async (_event, payload = {}) => {
    const settings = await getDashboardSettingsState(app);
    const pythonAppDirectory = resolvePythonAppDirectory();
    const runtimeDirectory = path.join(app.getPath("userData"), "dashboard-runtime");
    const workflow = {
      ...(payload.workflow ?? {}),
      outputDirectory: settings.outputDirectory,
      resolvedOutputDirectory: settings.resolvedOutputDirectory,
      appDirectory: pythonAppDirectory,
      runtimeDirectory,
    };
    const state = startQueue(payload.selectedIds, workflow, emitQueueState);
    emitQueueState(state);
    return state;
  });

  ipcMain.handle("dashboard:pause-queue", async () => {
    const state = pauseQueue();
    emitQueueState(state);
    return state;
  });

  ipcMain.handle("dashboard:resume-queue", async () => {
    const state = resumeQueue(emitQueueState);
    emitQueueState(state);
    return state;
  });

  ipcMain.handle("dashboard:cancel-queue", async () => {
    const state = cancelQueue(emitQueueState);
    emitQueueState(state);
    return state;
  });
}

module.exports = {
  registerDashboardIPC,
};
