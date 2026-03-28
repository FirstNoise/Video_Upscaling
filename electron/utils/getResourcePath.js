// electron/utils/getResourcePath.js
const { app } = require("electron");
const path = require("path");

function getResourcePath(...segments) {

  if (app.isPackaged) {
    return path.join(process.resourcesPath, ...segments);
  }

  return path.join(__dirname, "..", "..", ...segments);
}

module.exports = { getResourcePath };