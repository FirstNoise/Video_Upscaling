const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { existsSync, readdirSync } = require("fs");
const { spawn } = require("child_process");
const { dialog } = require("electron");
const { registerDashboardIPC } = require("./ipc/dashboardIPC");
const { getDashboardSettingsState } = require("./services/dashboardSettings");

let py = null;
let ready = false;
let outBuf = "";
let win;
const pending = new Map();

function resolveAppDataRoot() {
  if (app.isPackaged) {
    return path.join(path.dirname(process.execPath), "electron-runtime");
  }

  return path.join(app.getAppPath(), "electron-runtime");
}

app.setName("Video_Upscaling");
app.setPath("userData", resolveAppDataRoot());
app.setPath("sessionData", resolveAppDataRoot());

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
}

app.on("second-instance", () => {
  if (win) {
    if (win.isMinimized()) {
      win.restore();
    }
    win.focus();
  }
});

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
        const nestedFfmpeg = path.join(nestedBin, "ffmpeg.exe");
        const nestedFfprobe = path.join(nestedBin, "ffprobe.exe");
        if (existsSync(nestedFfmpeg) && existsSync(nestedFfprobe)) {
          return nestedBin;
        }

        try {
          const nestedEntries = readdirSync(path.join(candidate, entry.name), { withFileTypes: true });
          for (const nestedEntry of nestedEntries) {
            if (!nestedEntry.isDirectory()) {
              continue;
            }

            const deepBin = path.join(candidate, entry.name, nestedEntry.name, "bin");
            const deepFfmpeg = path.join(deepBin, "ffmpeg.exe");
            const deepFfprobe = path.join(deepBin, "ffprobe.exe");
            if (existsSync(deepFfmpeg) && existsSync(deepFfprobe)) {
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
  const workspaceRoot = path.join(__dirname, "..");
  const venvPython = path.join(workspaceRoot, "python", ".venv", "Scripts", "python.exe");

  if (existsSync(venvPython)) {
    return venvPython;
  }

  if (process.env.PYTHON_EXECUTABLE && existsSync(process.env.PYTHON_EXECUTABLE)) {
    return process.env.PYTHON_EXECUTABLE;
  }

  return "python";
}

function startPython() {
  const entry = path.join(__dirname, "..", "python", "dashboard_start.py");
  const pythonCommand = resolveDevPythonCommand();

  py = spawn(pythonCommand, ["-u", "-X", "utf8", entry], {
    cwd: path.join(__dirname, ".."),
    stdio: ["pipe", "pipe", "pipe"],
    env: createPythonRuntimeEnv(),
  });

  py.stdout.on("data", (chunk) => {
    outBuf += chunk.toString("utf8");
    let idx;

    while ((idx = outBuf.indexOf("\n")) >= 0) {
      const line = outBuf.slice(0, idx).trim();
      outBuf = outBuf.slice(idx + 1);

      if (!line) {
        continue;
      }

      try {
        const msg = JSON.parse(line);
        const resolver = pending.get(msg.id);

        if (resolver) {
          pending.delete(msg.id);
          resolver(msg.result);
        }
      } catch (error) {
        console.error("[PY OUT PARSE ERROR]", error, line);
      }
    }
  });

  py.stderr.on("data", (chunk) => {
    console.error("[PY STDERR]", chunk.toString());
  });

  py.on("spawn", () => {
    ready = true;
    void syncResidentModelPoolFromSettings();
  });

  py.on("exit", () => {
    ready = false;

    for (const [, resolve] of pending) {
      resolve([false, "python_exit", null]);
    }

    pending.clear();
    py = null;
  });
}

function resolvePythonAppDirectory() {
  return path.join(__dirname, "..", "python");
}

async function syncResidentModelPoolFromSettings() {
  try {
    if (!ready) {
      return;
    }

    const settings = await getDashboardSettingsState(app);
    await callPython("dashboard_set_resident_model_count", {
      count: settings.residentModelCount,
      model_name: "realesr-animevideov3",
      real_esrgan_root: path.join(resolvePythonAppDirectory(), "vendor", "Real-ESRGAN"),
    });
  } catch (error) {
    console.error("[RESIDENT MODEL SYNC FAILED]", error);
  }
}

function callPython(action, payload) {
  if (!ready) {
    return Promise.resolve([false, "python_not_ready", null]);
  }

  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    pending.set(id, resolve);
    py.stdin.write(JSON.stringify({ id, action, payload }) + "\n");
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1680,
    height: 980,
    icon: path.join(__dirname, "../python/resources/dashboard/app_icon.ico"),
    frame: false,
    titleBarStyle: "hidden",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: false,
      sandbox: false,
      webSecurity: false,
      roundedCorners: true,
      devTools: true,
    },
  });

  const isDev = process.env.NODE_ENV === "development";

  if (isDev) {
    win.loadURL("http://localhost:5173");
    win.webContents.openDevTools();
  } else {
    win.loadFile(path.join(__dirname, "..", "ui", "dist", "index.html"));
  }

  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.setMinimumSize(1440, 900);

  const emitWindowState = () => {
    if (win && !win.isDestroyed()) {
      win.webContents.send("window:maximized-state-changed", win.isMaximized());
    }
  };

  win.on("maximize", emitWindowState);
  win.on("unmaximize", emitWindowState);
  win.on("enter-full-screen", emitWindowState);
  win.on("leave-full-screen", emitWindowState);
  win.once("ready-to-show", emitWindowState);
}

let settingsWindow = null;

function createSettingsWindow() {
  if (settingsWindow) {
    settingsWindow.focus();
    return;
  }

  const isDev = process.env.NODE_ENV === "development";
  const settingsFile = !isDev
    ? path.join(__dirname, "..", "ui", "dist", "dialogs", "settings.html")
    : null;

  settingsWindow = new BrowserWindow({
    width: 1120,
    height: 700,
    frame: false,
    resizable: false,
    backgroundColor: "#1c1d20",
    parent: win,
    modal: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
      webSecurity: false,
      devTools: true,
    },
  });

  if (isDev) {
    settingsWindow.loadURL("http://localhost:5173/dialogs/settings.html");
  } else {
    settingsWindow.loadFile(settingsFile);
  }

  settingsWindow.once("ready-to-show", () => settingsWindow.show());
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

app.whenReady().then(() => {
  registerDashboardIPC({
    app,
    ipcMain,
    dialog,
    getMainWindow: () => win,
    invokePython: callPython,
  });

  startPython();
  createWindow();

  ipcMain.handle("window:is-maximized", () => win.isMaximized());
  ipcMain.handle("window:maximize", () => win.maximize());
  ipcMain.handle("window:unmaximize", () => win.unmaximize());
  ipcMain.on("window:minimize", () => win.minimize());
  ipcMain.on("window:close", () => win.close());

  ipcMain.on("open-settings-window", () => {
    createSettingsWindow();
  });

  ipcMain.on("reload-main-window", () => {
    if (win && !win.isDestroyed()) {
      win.reload();
    }
  });

  ipcMain.handle("pick-folder", async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: "폴더 선택",
      properties: ["openDirectory"],
    });

    if (canceled || filePaths.length === 0) {
      return null;
    }

    return filePaths[0];
  });
});
