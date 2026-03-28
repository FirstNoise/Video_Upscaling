const { createDashboardTaskRunner } = require("./dashboardTaskRunner");

let runtimeOptions = {
  runnerMode: "simulator",
  invokePython: null,
};
let currentWorkflow = null;

let queueState = {
  files: [],
  queueFileIds: [],
  currentFileId: null,
  currentStageLabel: "대기",
  currentFileProgress: 0,
  currentStageIndex: 0,
  totalStages: 0,
  overallProgress: 0,
  estimatedRemainingLabel: "--:--:--",
  elapsedTotalLabel: "--:--:--",
  preview: {
    beforePath: null,
    afterPath: null,
    beforeVersion: null,
    afterVersion: null,
    sampleTimeSeconds: null,
  },
  stageDetails: [],
  stageDiagnostics: [],
  stageRuntimeMetrics: {
    currentFrame: null,
    totalFrames: null,
    fps: null,
    remainingLabel: null,
  },
  currentIssue: null,
  queueStartedAt: null,
  updatedAt: new Date().toISOString(),
};

let activeRunner = null;
let activeStateChangeListener = null;

function normalizeProcessStatus(value) {
  if (
    value === "idle" ||
    value === "queued" ||
    value === "processing" ||
    value === "paused" ||
    value === "done" ||
    value === "failed"
  ) {
    return value;
  }

  return "idle";
}

function cloneFile(file) {
  return {
    ...file,
    processStatus: normalizeProcessStatus(file.processStatus),
  };
}

function cloneState() {
  return {
    files: queueState.files.map(cloneFile),
    queueFileIds: [...queueState.queueFileIds],
    currentFileId: queueState.currentFileId,
    currentStageLabel: queueState.currentStageLabel,
    currentFileProgress: queueState.currentFileProgress,
    currentStageIndex: queueState.currentStageIndex,
    totalStages: queueState.totalStages,
    overallProgress: queueState.overallProgress,
    estimatedRemainingLabel: queueState.estimatedRemainingLabel,
    elapsedTotalLabel: queueState.elapsedTotalLabel,
    preview: queueState.preview,
    stageDetails: queueState.stageDetails,
    stageDiagnostics: queueState.stageDiagnostics,
    stageRuntimeMetrics: queueState.stageRuntimeMetrics,
    currentIssue: queueState.currentIssue,
    updatedAt: queueState.updatedAt,
  };
}

function configureQueueRuntime(options = {}) {
  runtimeOptions = {
    ...runtimeOptions,
    ...options,
  };
}

function emitStateChange() {
  if (typeof activeStateChangeListener === "function") {
    activeStateChangeListener(cloneState());
  }
}

function stopRunner() {
  if (activeRunner) {
    activeRunner.stop();
    activeRunner = null;
  }
}

function formatRemainingTime(seconds) {
  const safeSeconds = Math.max(0, Math.round(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;

  return [hours, minutes, secs].map((value) => String(value).padStart(2, "0")).join(":");
}

function normalizeStageWeightLabel(label) {
  return typeof label === "string" ? label.trim() : "";
}

function resolveParallelSegmentMultiplier(workflow, stageLabel) {
  if (!workflow || workflow.parallelProcessMode !== "병렬 복수 처리") {
    return 1;
  }

  if (normalizeStageWeightLabel(stageLabel) !== "업스케일") {
    return 1;
  }

  const raw = typeof workflow.parallelSegmentCount === "string" ? workflow.parallelSegmentCount.trim() : "";
  const numeric = raw.endsWith("구간") ? raw.slice(0, -2) : raw;
  const parsed = Number.parseInt(numeric, 10);

  if (!Number.isFinite(parsed)) {
    return 1;
  }

  return Math.min(4, Math.max(1, parsed));
}

function scaleStageRuntimeMetrics(metrics, multiplier) {
  if (!metrics || typeof metrics !== "object" || multiplier <= 1) {
    return metrics;
  }

  const scaled = { ...metrics };

  if (Number.isFinite(scaled.currentFrame)) {
    scaled.currentFrame = scaled.currentFrame * multiplier;
  }

  if (Number.isFinite(scaled.totalFrames)) {
    scaled.totalFrames = scaled.totalFrames * multiplier;
  }

  if (Number.isFinite(scaled.fps)) {
    scaled.fps = scaled.fps * multiplier;
  }

  return scaled;
}

function resolveBaseStageWeight(label) {
  const normalized = normalizeStageWeightLabel(label);

  if (normalized === "오디오 추출") {
    return 0.08;
  }

  if (normalized === "업스케일") {
    return 0.56;
  }

  if (normalized === "프레임 보간") {
    return 0.24;
  }

  if (normalized === "최종 인코드") {
    return 0.09;
  }

  if (normalized === "최종 병합") {
    return 0.03;
  }

  return 0.05;
}

function buildStageWeightMap(stageDetails = []) {
  const labels = Array.isArray(stageDetails) && stageDetails.length
    ? stageDetails.map((stage) => normalizeStageWeightLabel(stage?.label)).filter(Boolean)
    : [];
  const totalWeight = labels.reduce((sum, label) => sum + resolveBaseStageWeight(label), 0);

  if (!labels.length || totalWeight <= 0) {
    return new Map();
  }

  return new Map(labels.map((label) => [label, resolveBaseStageWeight(label) / totalWeight]));
}

function updateDerivedState() {
  const queueFileIdSet = new Set(queueState.queueFileIds);
  const scopedFiles = queueState.queueFileIds.length
    ? queueState.files.filter((file) => queueFileIdSet.has(file.id))
    : queueState.files.filter((file) =>
        ["queued", "processing", "paused", "done", "failed"].includes(file.processStatus),
      );
  const totalFiles = scopedFiles.length;
  const doneCount = scopedFiles.filter((file) => file.processStatus === "done").length;
  const failedCount = scopedFiles.filter((file) => file.processStatus === "failed").length;
  const activeFile =
    scopedFiles.find((file) => file.processStatus === "processing") ??
    scopedFiles.find((file) => file.processStatus === "paused") ??
    null;

  queueState.currentFileId = activeFile?.id ?? null;

  if (!activeFile) {
    if (doneCount === totalFiles && totalFiles > 0) {
      queueState.currentStageLabel = "완료";
    } else if (failedCount > 0) {
      queueState.currentStageLabel = "중단";
    } else {
      queueState.currentStageLabel = "대기";
    }
  } else if (activeFile.processStatus === "paused") {
    queueState.currentStageLabel = "일시정지";
  }

  const runtimeStagePercent =
    activeFile &&
    queueState.stageRuntimeMetrics &&
    Number.isFinite(queueState.stageRuntimeMetrics.currentFrame) &&
    Number.isFinite(queueState.stageRuntimeMetrics.totalFrames) &&
    queueState.stageRuntimeMetrics.totalFrames > 0
      ? (queueState.stageRuntimeMetrics.currentFrame / queueState.stageRuntimeMetrics.totalFrames) * 100
      : null;
  const effectiveStageProgress =
    runtimeStagePercent != null
      ? Math.max(queueState.currentFileProgress || 0, runtimeStagePercent)
      : queueState.currentFileProgress || 0;
  const baseProgress = totalFiles > 0 ? doneCount / totalFiles : 0;
  const stageWeightMap = buildStageWeightMap(queueState.stageDetails);
  const completedStageWeight = queueState.stageDetails.reduce((sum, stage) => {
    if (stage?.status !== "done") {
      return sum;
    }

    return sum + (stageWeightMap.get(normalizeStageWeightLabel(stage.label)) ?? 0);
  }, 0);
  const activeStageWeight =
    stageWeightMap.get(
      normalizeStageWeightLabel(
        queueState.stageDetails.find((stage) => stage?.status === "running")?.label ?? queueState.currentStageLabel,
      ),
    ) ?? 0;
  const stageFraction = activeFile
    ? Math.min(1, completedStageWeight + activeStageWeight * (effectiveStageProgress / 100))
    : 0;
  const activeContribution = totalFiles > 0 && activeFile ? stageFraction / totalFiles : 0;
  const overallFraction = Math.min(1, baseProgress + activeContribution);
  queueState.overallProgress = Math.min(100, Math.round(overallFraction * 1000) / 10);

  if (activeFile && queueState.queueStartedAt && queueState.overallProgress > 0) {
    const elapsedSeconds = Math.max(1, (Date.now() - queueState.queueStartedAt) / 1000);
    queueState.elapsedTotalLabel = formatRemainingTime(elapsedSeconds);
    const estimatedTotalSeconds = elapsedSeconds / (queueState.overallProgress / 100);
    queueState.estimatedRemainingLabel = formatRemainingTime(
      Math.max(0, estimatedTotalSeconds - elapsedSeconds),
    );
  } else if (doneCount === totalFiles && totalFiles > 0) {
    queueState.estimatedRemainingLabel = "00:00:00";
    if (queueState.queueStartedAt) {
      const elapsedSeconds = Math.max(1, (Date.now() - queueState.queueStartedAt) / 1000);
      queueState.elapsedTotalLabel = formatRemainingTime(elapsedSeconds);
    } else {
      queueState.elapsedTotalLabel = "--:--:--";
    }
  } else {
    queueState.estimatedRemainingLabel = "--:--:--";
    queueState.elapsedTotalLabel = "--:--:--";
  }
}

function startNextQueuedFile() {
  const nextQueuedFile = queueState.files.find((file) => file.processStatus === "queued");

  if (!nextQueuedFile) {
    stopRunner();
    queueState.currentFileProgress = 100;
    queueState.currentStageIndex = queueState.totalStages > 0 ? Math.max(queueState.totalStages - 1, 0) : 0;
    updateDerivedState();
    queueState.updatedAt = new Date().toISOString();
    emitStateChange();
    return;
  }

  queueState.files = queueState.files.map((file) =>
    file.id === nextQueuedFile.id ? { ...cloneFile(file), processStatus: "processing" } : cloneFile(file),
  );
  queueState.currentFileProgress = 0;
  queueState.currentStageIndex = 0;
  queueState.currentStageLabel = "오디오 추출";
  queueState.updatedAt = new Date().toISOString();
  mountRunner();
  emitStateChange();
}

function mountRunner() {
  stopRunner();

  const processingFile = queueState.files.find((file) => file.processStatus === "processing");

  if (!processingFile) {
    updateDerivedState();
    return;
  }

  activeRunner = createDashboardTaskRunner({
    mode: runtimeOptions.runnerMode,
    invokePython: runtimeOptions.invokePython,
    onProgress: ({
      progress,
      overallProgress,
      stageIndex,
      totalStages,
      stageProgress,
      stageLabel,
      preview,
      stageDetails,
      stageDiagnostics,
      stageRuntimeMetrics,
    }) => {
      const runtimeMetricMultiplier = resolveParallelSegmentMultiplier(currentWorkflow, stageLabel);
      const displayRuntimeMetrics = scaleStageRuntimeMetrics(stageRuntimeMetrics, runtimeMetricMultiplier);
      queueState.currentFileProgress = Number.isFinite(stageProgress) ? stageProgress : progress;
      queueState.currentStageIndex = Number.isFinite(stageIndex) ? stageIndex : 0;
      queueState.totalStages = Number.isFinite(totalStages) ? totalStages : queueState.totalStages;
      queueState.currentStageLabel = stageLabel;
      queueState.preview = {
        beforePath: typeof preview?.beforePath === "string" ? preview.beforePath : null,
        afterPath: typeof preview?.afterPath === "string" ? preview.afterPath : null,
        beforeVersion: Number.isFinite(preview?.beforeVersion) ? preview.beforeVersion : null,
        afterVersion: Number.isFinite(preview?.afterVersion) ? preview.afterVersion : null,
        sampleTimeSeconds: Number.isFinite(preview?.sampleTimeSeconds) ? preview.sampleTimeSeconds : null,
      };
      queueState.stageDetails = Array.isArray(stageDetails) ? stageDetails : [];
      queueState.stageDiagnostics = Array.isArray(stageDiagnostics) ? stageDiagnostics : [];
      queueState.stageRuntimeMetrics =
        displayRuntimeMetrics && typeof displayRuntimeMetrics === "object"
          ? displayRuntimeMetrics
          : queueState.stageRuntimeMetrics;
      queueState.currentIssue = null;
      if (Number.isFinite(overallProgress) && overallProgress >= 100) {
        queueState.currentFileProgress = 100;
      }
      queueState.updatedAt = new Date().toISOString();
      updateDerivedState();
      emitStateChange();
    },
    onDone: () => {
      console.info("[dashboard:queue:file-done]", {
        fileId: processingFile.id,
        fileName: processingFile.name,
      });
      queueState.files = queueState.files.map((file) =>
        file.id === processingFile.id ? { ...cloneFile(file), processStatus: "done" } : cloneFile(file),
      );
      queueState.currentFileProgress = 100;
      queueState.currentStageIndex = queueState.totalStages > 0 ? Math.max(queueState.totalStages - 1, 0) : 0;
      updateDerivedState();
      startNextQueuedFile();
    },
    onError: (error) => {
      console.error("[dashboard:queue:file-error]", {
        fileId: processingFile.id,
        fileName: processingFile.name,
        code: error?.code ?? null,
        userMessage: error?.userMessage ?? null,
        diagnosticMessage: error?.diagnosticMessage ?? null,
      });
      stopRunner();
      queueState.files = queueState.files.map((file) => {
        if (file.id === processingFile.id) {
          return { ...cloneFile(file), processStatus: "failed" };
        }

        if (file.processStatus === "queued" || file.processStatus === "processing") {
          return { ...cloneFile(file), processStatus: "idle" };
        }

        return cloneFile(file);
      });
      queueState.currentFileProgress = 0;
      queueState.currentStageIndex = 0;
      queueState.currentStageLabel =
        error && typeof error.userMessage === "string" && error.userMessage.trim()
          ? error.userMessage
          : "작업 실패";
      queueState.currentIssue = {
        userMessage:
          error && typeof error.userMessage === "string" && error.userMessage.trim()
            ? error.userMessage
            : "작업이 중단되었습니다.",
        diagnosticMessage:
          error && typeof error.diagnosticMessage === "string" && error.diagnosticMessage.trim()
            ? error.diagnosticMessage
            : error && typeof error.code === "string" && error.code.trim()
            ? error.code
            : "dashboard_unknown_error",
      };
      queueState.updatedAt = new Date().toISOString();
      updateDerivedState();
      emitStateChange();
    },
  });

  activeRunner.start({
    file: cloneFile(processingFile),
    workflow: currentWorkflow,
  });
}

function setQueueFiles(files = []) {
  stopRunner();
  queueState = {
    files: Array.isArray(files) ? files.map(cloneFile) : [],
    queueFileIds: [],
    currentFileId: null,
    currentStageLabel: "대기",
    currentFileProgress: 0,
    currentStageIndex: 0,
    totalStages: 0,
    overallProgress: 0,
    estimatedRemainingLabel: "--:--:--",
    elapsedTotalLabel: "--:--:--",
    preview: {
      beforePath: null,
      afterPath: null,
      beforeVersion: null,
      afterVersion: null,
      sampleTimeSeconds: null,
    },
    stageDetails: [],
    stageDiagnostics: [],
    stageRuntimeMetrics: {
      currentFrame: null,
      totalFrames: null,
      fps: null,
      remainingLabel: null,
    },
    currentIssue: null,
    queueStartedAt: null,
    updatedAt: new Date().toISOString(),
  };
  currentWorkflow = null;
  updateDerivedState();

  return cloneState();
}

function startQueue(selectedIds = [], workflow = null, onStateChange) {
  activeStateChangeListener = onStateChange ?? activeStateChangeListener;
  currentWorkflow = workflow;

  const selectedSet = new Set(Array.isArray(selectedIds) ? selectedIds : []);
  const matchedQueueFiles = queueState.files.filter((file) => selectedSet.has(file.id));
  let assignedProcessing = false;

  queueState = {
    files: queueState.files.map((file) => {
      if (file.processStatus === "done") {
        return cloneFile(file);
      }

      if (!selectedSet.has(file.id)) {
        return { ...cloneFile(file), processStatus: "idle" };
      }

      if (!assignedProcessing) {
        assignedProcessing = true;
        return { ...cloneFile(file), processStatus: "processing" };
      }

      return { ...cloneFile(file), processStatus: "queued" };
    }),
    queueFileIds: matchedQueueFiles.map((file) => file.id),
    currentFileId: null,
    currentStageLabel: "대기",
    currentFileProgress: 0,
    currentStageIndex: 0,
    totalStages: workflow?.frameInterpolationEnabled ? 5 : 4,
    overallProgress: 0,
    estimatedRemainingLabel: "--:--:--",
    elapsedTotalLabel: "--:--:--",
    preview: {
      beforePath: null,
      afterPath: null,
      beforeVersion: null,
      afterVersion: null,
      sampleTimeSeconds: null,
    },
    stageDetails: [],
    stageDiagnostics: [],
    stageRuntimeMetrics: {
      currentFrame: null,
      totalFrames: null,
      fps: null,
      remainingLabel: null,
    },
    currentIssue:
      selectedSet.size > 0 && matchedQueueFiles.length === 0
        ? {
            userMessage: "선택한 파일을 메인 큐에서 찾지 못해 작업을 시작하지 못했습니다.",
            diagnosticMessage: "dashboard_queue_selection_mismatch",
          }
        : null,
    queueStartedAt: Date.now(),
    updatedAt: new Date().toISOString(),
  };
  updateDerivedState();

  if (selectedSet.size === 0 || matchedQueueFiles.length === 0) {
    emitStateChange();
    return cloneState();
  }

  mountRunner();

  return cloneState();
}

function pauseQueue() {
  if (activeRunner) {
    activeRunner.pause();
  }

  queueState = {
    ...queueState,
    files: queueState.files.map((file) =>
      file.processStatus === "processing" ? { ...cloneFile(file), processStatus: "paused" } : cloneFile(file),
    ),
    currentStageLabel: "일시정지",
    updatedAt: new Date().toISOString(),
  };
  updateDerivedState();

  return cloneState();
}

function resumeQueue(onStateChange) {
  activeStateChangeListener = onStateChange ?? activeStateChangeListener;
  const pausedFile = queueState.files.find((file) => file.processStatus === "paused");

  queueState = {
    ...queueState,
    files: queueState.files.map((file) =>
      pausedFile && file.id === pausedFile.id ? { ...cloneFile(file), processStatus: "processing" } : cloneFile(file),
    ),
    updatedAt: new Date().toISOString(),
  };
  updateDerivedState();

  if (activeRunner) {
    activeRunner.resume();
  } else if (pausedFile) {
    mountRunner();
  }

  return cloneState();
}

function cancelQueue(onStateChange) {
  activeStateChangeListener = onStateChange ?? activeStateChangeListener;
  stopRunner();

  queueState = {
    ...queueState,
    files: queueState.files.map((file) => {
      if (file.processStatus === "processing" || file.processStatus === "queued" || file.processStatus === "paused") {
        return { ...cloneFile(file), processStatus: "idle" };
      }

      return cloneFile(file);
    }),
    queueFileIds: [],
    currentFileId: null,
    currentStageLabel: "작업 취소됨",
    currentFileProgress: 0,
    currentStageIndex: 0,
    totalStages: 0,
    overallProgress: 0,
    estimatedRemainingLabel: "--:--:--",
    elapsedTotalLabel: "--:--:--",
    stageDetails: [],
    stageDiagnostics: [],
    stageRuntimeMetrics: {
      currentFrame: null,
      totalFrames: null,
      fps: null,
      remainingLabel: null,
    },
    currentIssue: {
      userMessage: "사용자가 작업을 취소했습니다.",
      diagnosticMessage: "dashboard_job_canceled_by_user",
    },
    updatedAt: new Date().toISOString(),
  };
  updateDerivedState();

  return cloneState();
}

function getQueueState() {
  return cloneState();
}

module.exports = {
  configureQueueRuntime,
  getQueueState,
  cancelQueue,
  pauseQueue,
  resumeQueue,
  setQueueFiles,
  startQueue,
};
