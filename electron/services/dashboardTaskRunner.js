const DEFAULT_STAGES = ["오디오 추출", "업스케일", "AV1 인코드"];
const DEFAULT_TICK_MS = 1000;
const DEFAULT_PROGRESS_STEP = 8;
const PYTHON_POLL_MS = 1000;
const WINDOWS_SAFE_NAME_PATTERN = /[<>:"/\\|?*\u0000-\u001F]+/g;

function resolveStageLabel(progress) {
  const stageIndex = Math.min(DEFAULT_STAGES.length - 1, Math.floor(progress / 34));
  return DEFAULT_STAGES[stageIndex];
}

function createSafeJobId(file) {
  const baseName =
    (typeof file?.name === "string" && file.name.trim()) ||
    (typeof file?.id === "string" && file.id.trim()) ||
    "dashboard-job";

  const sanitized = baseName
    .replace(WINDOWS_SAFE_NAME_PATTERN, "-")
    .replace(/\s+/g, "-")
    .replace(/\.+$/g, "")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");

  return `${sanitized || "dashboard-job"}-${Date.now()}`;
}

function createSimulatorDashboardTaskRunner({ onProgress, onDone }) {
  let timer = null;
  let progress = 0;

  const emitProgress = () => {
    const stageIndex = Math.min(DEFAULT_STAGES.length - 1, Math.floor(progress / 34));
    const stageStartProgress = stageIndex * 34;
    const stageProgress = Math.max(0, Math.min(100, Math.round(((progress - stageStartProgress) / 34) * 100)));

    if (typeof onProgress === "function") {
      onProgress({
        progress,
        overallProgress: progress,
        stageIndex,
        totalStages: DEFAULT_STAGES.length,
        stageProgress,
        stageLabel: resolveStageLabel(progress),
      });
    }
  };

  const clear = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  return {
    kind: "simulator",
    start(_job) {
      clear();
      progress = 0;
      emitProgress();

      timer = setInterval(() => {
        progress = Math.min(100, progress + DEFAULT_PROGRESS_STEP);
        emitProgress();

        if (progress >= 100) {
          clear();
          if (typeof onDone === "function") {
            onDone();
          }
        }
      }, DEFAULT_TICK_MS);
    },
    pause() {
      clear();
    },
    resume() {
      if (timer || progress >= 100) {
        return;
      }

      timer = setInterval(() => {
        progress = Math.min(100, progress + DEFAULT_PROGRESS_STEP);
        emitProgress();

        if (progress >= 100) {
          clear();
          if (typeof onDone === "function") {
            onDone();
          }
        }
      }, DEFAULT_TICK_MS);
    },
    stop() {
      clear();
      progress = 0;
    },
    getProgress() {
      return progress;
    },
  };
}

function createRunnerError(code, cause) {
  const error = new Error(code);
  error.code = code;
  error.cause = cause;
  return error;
}

function normalizeErrorText(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "dashboard_unknown_error";
}

function summarizeRunnerError(code) {
  const normalized = normalizeErrorText(code);

  if (normalized.includes("ffmpeg_not_found")) {
    return "FFmpeg를 찾지 못했습니다.";
  }

  if (normalized.includes("ffprobe_not_found")) {
    return "FFprobe를 찾지 못했습니다.";
  }

  if (normalized.includes("dashboard_job_canceled") || normalized.includes("canceled")) {
    return "작업이 취소되었습니다.";
  }

  if (normalized.includes("realesrgan")) {
    return "업스케일 단계에서 문제가 발생했습니다.";
  }

  if (normalized.includes("practical_rife") || normalized.includes("rife")) {
    return "프레임 보간 단계에서 문제가 발생했습니다.";
  }

  if (normalized.includes("stage_command_failed")) {
    return "처리 단계 실행 중 문제가 발생했습니다.";
  }

  if (normalized.includes("command_not_found")) {
    return "필요한 실행 파일을 찾지 못했습니다.";
  }

  if (normalized.includes("dashboard_start")) {
    return "작업 시작 준비 중 문제가 발생했습니다.";
  }

  if (normalized.includes("dashboard_status")) {
    return "작업 상태를 확인하는 중 문제가 발생했습니다.";
  }

  return "작업이 중단되었습니다.";
}

function normalizePythonEnvelope(result) {
  if (Array.isArray(result)) {
    const [ok, message, payload] = result;

    return {
      ok: Boolean(ok),
      message: typeof message === "string" ? message : "",
      payload: payload && typeof payload === "object" ? payload : {},
    };
  }

  return {
    ok: false,
    message: "invalid_python_result",
    payload: {},
  };
}

function summarizeAdapter(adapter) {
  if (typeof adapter !== "string" || !adapter.trim()) {
    return {
      routeLabel: "자동 처리",
      usesRecovery: false,
    };
  }

  if (adapter.includes("realesrgan") || adapter.includes("practical-rife")) {
    return {
      routeLabel: "AI 처리",
      usesRecovery: false,
    };
  }

  return {
    routeLabel: "기본 처리",
    usesRecovery: false,
  };
}

function normalizeStageDetails(stageDetails) {
  if (!Array.isArray(stageDetails)) {
    return [];
  }

  return stageDetails.map((stage) => {
    const adapter = typeof stage?.adapter === "string" ? stage.adapter : "";
    const summary = summarizeAdapter(adapter);

    return {
      label: typeof stage?.label === "string" ? stage.label : "단계",
      status: typeof stage?.status === "string" ? stage.status : "pending",
      routeLabel: summary.routeLabel,
      usesRecovery: summary.usesRecovery,
      previewPath: typeof stage?.previewPath === "string" ? stage.previewPath : null,
    };
  });
}

function normalizeStageRuntimeMetrics(metrics) {
  if (!metrics || typeof metrics !== "object") {
    return {
      currentFrame: null,
      totalFrames: null,
      fps: null,
      remainingLabel: null,
    };
  }

  return {
    currentFrame: Number.isFinite(metrics.currentFrame) ? metrics.currentFrame : null,
    totalFrames: Number.isFinite(metrics.totalFrames) ? metrics.totalFrames : null,
    fps: Number.isFinite(metrics.fps) ? metrics.fps : null,
    remainingLabel: typeof metrics.remainingLabel === "string" ? metrics.remainingLabel : null,
  };
}

function createPythonDashboardTaskRunner({ onProgress, onDone, onError, invokePython }) {
  let jobId = null;
  let pollTimer = null;
  let isStopped = false;

  const clearPoll = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const emitProgressFromPayload = (payload) => {
    if (typeof onProgress !== "function") {
      return;
    }

    const stageIndex = Number.isFinite(payload?.stage_index) ? payload.stage_index : 0;
    const totalStages = Number.isFinite(payload?.total_stages) ? payload.total_stages : 0;
    const stageProgress = Number.isFinite(payload?.stage_progress) ? payload.stage_progress : 0;

    onProgress({
      progress: Number.isFinite(payload?.progress) ? payload.progress : 0,
      overallProgress: Number.isFinite(payload?.overall_progress) ? payload.overall_progress : null,
      stageIndex,
      totalStages,
      stageProgress,
      stageLabel:
        typeof payload?.stage_label === "string" && payload.stage_label.trim()
          ? payload.stage_label
          : DEFAULT_STAGES[0],
      rawStatus: typeof payload?.status === "string" ? payload.status : "running",
      preview: payload?.preview && typeof payload.preview === "object" ? payload.preview : null,
      stageDetails: normalizeStageDetails(payload?.stage_details),
      stageDiagnostics: Array.isArray(payload?.stage_details) ? payload.stage_details : [],
      stageRuntimeMetrics: normalizeStageRuntimeMetrics(payload?.stage_runtime_metrics),
    });
  };

  const pollStatus = async () => {
    if (!jobId || isStopped || typeof invokePython !== "function") {
      return;
    }

    try {
      const envelope = normalizePythonEnvelope(
        await invokePython("dashboard_get_job_status", {
          job_id: jobId,
        }),
      );

      if (!envelope.ok) {
        console.error("[dashboard:status:failed]", {
          jobId,
          message: envelope.message || "dashboard_status_failed",
        });
        clearPoll();
        if (typeof onError === "function") {
          const error = createRunnerError(envelope.message || "dashboard_status_failed");
          error.userMessage = summarizeRunnerError(envelope.message);
          error.diagnosticMessage = normalizeErrorText(envelope.message);
          onError(error);
        }
        return;
      }

      emitProgressFromPayload(envelope.payload);

      if (envelope.payload.status === "done") {
        console.info("[dashboard:status:done]", {
          jobId,
          progress: envelope.payload.progress,
          stage: envelope.payload.stage_label,
        });
        clearPoll();
        if (typeof onDone === "function") {
          onDone();
        }
        return;
      }

      if (["failed", "canceled"].includes(envelope.payload.status)) {
        console.error("[dashboard:status:terminal]", {
          jobId,
          status: envelope.payload.status,
          error: envelope.payload.error || envelope.payload.status,
          stage: envelope.payload.stage_label,
          progress: envelope.payload.progress,
        });
        clearPoll();
        if (typeof onError === "function") {
          const diagnosticMessage = normalizeErrorText(envelope.payload.error || envelope.payload.status);
          const error = createRunnerError(diagnosticMessage);
          error.userMessage = summarizeRunnerError(diagnosticMessage);
          error.diagnosticMessage = diagnosticMessage;
          onError(error);
        }
      }
    } catch (error) {
      clearPoll();
      if (typeof onError === "function") {
        const runnerError = createRunnerError("dashboard_status_exception", error);
        runnerError.userMessage = summarizeRunnerError("dashboard_status_exception");
        runnerError.diagnosticMessage =
          error instanceof Error && error.message ? error.message : "dashboard_status_exception";
        onError(runnerError);
      }
    }
  };

  const ensurePolling = () => {
    if (pollTimer) {
      return;
    }

    pollTimer = setInterval(() => {
      void pollStatus();
    }, PYTHON_POLL_MS);
  };

  return {
    kind: "python",
    async start(job) {
      if (typeof invokePython !== "function") {
        if (typeof onError === "function") {
          onError(createRunnerError("python_bridge_unavailable"));
        }
        return;
      }

      isStopped = false;
      clearPoll();
      jobId = createSafeJobId(job?.file);

      try {
        console.info("[dashboard:start:request]", {
          jobId,
          filePath: job?.file?.path,
          fileName: job?.file?.name,
          workflow: job?.workflow ?? {},
        });
        const envelope = normalizePythonEnvelope(
          await invokePython("dashboard_start_job", {
            job_id: jobId,
            file_path: job?.file?.path,
            file_name: job?.file?.name,
            workflow: job?.workflow ?? {},
          }),
        );

        if (!envelope.ok) {
          console.error("[dashboard:start:failed]", {
            jobId,
            message: envelope.message || "dashboard_start_failed",
          });
          if (typeof onError === "function") {
            const error = createRunnerError(envelope.message || "dashboard_start_failed");
            error.userMessage = summarizeRunnerError(envelope.message);
            error.diagnosticMessage = normalizeErrorText(envelope.message);
            onError(error);
          }
          return;
        }

        console.info("[dashboard:start:accepted]", {
          jobId,
          progress: envelope.payload?.progress,
          stage: envelope.payload?.stage_label,
          status: envelope.payload?.status,
        });
        emitProgressFromPayload(envelope.payload);
        ensurePolling();
        await pollStatus();
      } catch (error) {
        console.error("[dashboard:start:exception]", {
          jobId,
          message: error instanceof Error ? error.message : "dashboard_start_exception",
        });
        if (typeof onError === "function") {
          const runnerError = createRunnerError("dashboard_start_exception", error);
          runnerError.userMessage = summarizeRunnerError("dashboard_start_exception");
          runnerError.diagnosticMessage =
            error instanceof Error && error.message ? error.message : "dashboard_start_exception";
          onError(runnerError);
        }
      }
    },
    async pause() {
      if (!jobId || typeof invokePython !== "function") {
        return;
      }

      await invokePython("dashboard_pause_job", {
        job_id: jobId,
      });
      console.info("[dashboard:pause]", { jobId });
      await pollStatus();
    },
    async resume() {
      if (!jobId || typeof invokePython !== "function") {
        return;
      }

      await invokePython("dashboard_resume_job", {
        job_id: jobId,
      });
      console.info("[dashboard:resume]", { jobId });
      ensurePolling();
      await pollStatus();
    },
    async stop() {
      isStopped = true;
      clearPoll();

      if (jobId && typeof invokePython === "function") {
        try {
          console.info("[dashboard:cancel]", { jobId });
          await invokePython("dashboard_cancel_job", {
            job_id: jobId,
          });
        } catch (_) {}
      }

      jobId = null;
    },
    getProgress() {
      return 0;
    },
  };
}

function createDashboardTaskRunner({ mode = "simulator", onProgress, onDone, onError, invokePython }) {
  if (mode === "python") {
    return createPythonDashboardTaskRunner({ onProgress, onDone, onError, invokePython });
  }

  return createSimulatorDashboardTaskRunner({ onProgress, onDone });
}

module.exports = {
  createDashboardTaskRunner,
};
