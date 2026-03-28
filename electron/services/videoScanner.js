const fs = require("fs/promises");
const path = require("path");
const { execFile } = require("child_process");
const { existsSync, readdirSync } = require("fs");

const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  ".mp4",
  ".mkv",
  ".avi",
  ".mov",
  ".wmv",
  ".flv",
  ".webm",
  ".mpeg",
  ".mpg",
  ".m4v",
  ".ts",
]);

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }

  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;

  if (hours > 0) {
    return [hours, minutes, secs].map((value) => String(value).padStart(2, "0")).join(":");
  }

  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function parseResolution(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }

  const commonLabels = new Map([
    [2160, "4K"],
    [1440, "1440p"],
    [1080, "1080p"],
    [720, "720p"],
    [480, "480p"],
  ]);

  return commonLabels.get(height) ?? `${height}p`;
}

function findMediaToolPath(toolName) {
  const directPath = process.env.PATH
    ?.split(path.delimiter)
    .map((entry) => path.join(entry, `${toolName}.exe`))
    .find((candidate) => existsSync(candidate));

  if (directPath) {
    return directPath;
  }

  const envBin = process.env.FFMPEG_BIN;
  if (envBin) {
    const candidate = path.join(envBin, `${toolName}.exe`);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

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

    const directCandidate = path.join(candidate, `${toolName}.exe`);
    if (existsSync(directCandidate)) {
      return directCandidate;
    }

    try {
      const entries = readdirSync(candidate, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.toLowerCase().includes("ffmpeg")) {
          continue;
        }

        const nestedBin = path.join(candidate, entry.name, "bin", `${toolName}.exe`);
        if (existsSync(nestedBin)) {
          return nestedBin;
        }

        const nestedRoot = path.join(candidate, entry.name);
        const nestedEntries = readdirSync(nestedRoot, { withFileTypes: true });
        for (const nestedEntry of nestedEntries) {
          if (!nestedEntry.isDirectory()) {
            continue;
          }

          const deepCandidate = path.join(nestedRoot, nestedEntry.name, "bin", `${toolName}.exe`);
          if (existsSync(deepCandidate)) {
            return deepCandidate;
          }
        }
      }
    } catch (_) {}
  }

  return `${toolName}.exe`;
}

function probeVideoMetadata(filePath) {
  return new Promise((resolve) => {
    const ffprobePath = findMediaToolPath("ffprobe");

    execFile(
      ffprobePath,
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height:format=duration",
        "-of",
        "json",
        filePath,
      ],
      { windowsHide: true, timeout: 4000 },
      (error, stdout) => {
        if (error || !stdout) {
          resolve({
            duration: null,
            resolution: null,
          });
          return;
        }

        try {
          const parsed = JSON.parse(stdout);
          const stream = Array.isArray(parsed.streams) ? parsed.streams[0] ?? {} : {};
          const durationSeconds = Number(parsed?.format?.duration);
          const width = Number(stream.width);
          const height = Number(stream.height);

          resolve({
            duration: formatDuration(durationSeconds),
            resolution: parseResolution(width, height),
          });
        } catch (_) {
          resolve({
            duration: null,
            resolution: null,
          });
        }
      },
    );
  });
}

async function scanVideoFolder(folderPath) {
  const directoryEntries = await fs.readdir(folderPath, { withFileTypes: true });
  const videoEntries = directoryEntries
    .filter((entry) => entry.isFile())
    .filter((entry) => SUPPORTED_VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

  const files = [];

  for (const entry of videoEntries) {
    const absolutePath = path.join(folderPath, entry.name);
    const stats = await fs.stat(absolutePath);
    const metadata = await probeVideoMetadata(absolutePath);

    files.push({
      id: absolutePath,
      path: absolutePath,
      name: entry.name,
      extension: path.extname(entry.name).replace(/^\./, "").toUpperCase(),
      sizeBytes: stats.size,
      modifiedAt: stats.mtime.toISOString(),
      duration: metadata.duration,
      resolution: metadata.resolution,
      processStatus: "idle",
    });
  }

  return {
    folderPath,
    files,
    scannedAt: new Date().toISOString(),
  };
}

module.exports = {
  scanVideoFolder,
  SUPPORTED_VIDEO_EXTENSIONS,
};
