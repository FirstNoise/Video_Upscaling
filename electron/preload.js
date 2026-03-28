const { ipcRenderer } = require("electron");

window.electronAPI ??= {};

window.electronAPI.isMaximized = () => ipcRenderer.invoke("window:is-maximized");
window.electronAPI.maximize = () => ipcRenderer.invoke("window:maximize");
window.electronAPI.unmaximize = () => ipcRenderer.invoke("window:unmaximize");
window.electronAPI.minimize = () => ipcRenderer.send("window:minimize");
window.electronAPI.close = () => ipcRenderer.send("window:close");
window.electronAPI.onMaximizedStateChanged = (callback) => {
  const listener = (_event, isMaximized) => callback(Boolean(isMaximized));
  ipcRenderer.on("window:maximized-state-changed", listener);

  return () => {
    ipcRenderer.removeListener("window:maximized-state-changed", listener);
  };
};

window.electronAPI.openSettingsWindow = () => ipcRenderer.send("open-settings-window");
window.electronAPI.pickFolder = () => ipcRenderer.invoke("pick-folder");
window.electronAPI.pickVideoFolder = () => ipcRenderer.invoke("dashboard:pick-video-folder");
window.electronAPI.scanVideoFolder = (folderPath) => ipcRenderer.invoke("dashboard:scan-folder", folderPath);
window.electronAPI.getDashboardQueueState = () => ipcRenderer.invoke("dashboard:get-queue-state");
window.electronAPI.getDashboardGpuStatus = () => ipcRenderer.invoke("dashboard:get-gpu-status");
window.electronAPI.startDashboardQueue = (payload) => ipcRenderer.invoke("dashboard:start-queue", payload);
window.electronAPI.pauseDashboardQueue = () => ipcRenderer.invoke("dashboard:pause-queue");
window.electronAPI.resumeDashboardQueue = () => ipcRenderer.invoke("dashboard:resume-queue");
window.electronAPI.cancelDashboardQueue = () => ipcRenderer.invoke("dashboard:cancel-queue");
window.electronAPI.loadDashboardSettings = () => ipcRenderer.invoke("dashboard:load-settings");
window.electronAPI.saveDashboardSettings = (settings) =>
  ipcRenderer.invoke("dashboard:save-settings", settings);
window.electronAPI.onDashboardSettingsChanged = (callback) => {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on("dashboard:settings-changed", listener);

  return () => {
    ipcRenderer.removeListener("dashboard:settings-changed", listener);
  };
};
window.electronAPI.onDashboardQueueStateChanged = (callback) => {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on("dashboard:queue-state-changed", listener);

  return () => {
    ipcRenderer.removeListener("dashboard:queue-state-changed", listener);
  };
};
window.electronAPI.reloadMain = () => ipcRenderer.send("reload-main-window");
