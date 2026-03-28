import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { ControlTowerPanel } from "./components/dashboard/ControlTowerPanel";
import { PreviewPanels } from "./components/dashboard/PreviewPanels";
import { QueueWorkspace } from "./components/dashboard/QueueWorkspace";
import { WindowChrome } from "./components/dashboard/WindowChrome";
import { WorkflowSidebar } from "./components/dashboard/WorkflowSidebar";
import { usePersistentScroll } from "./hooks/usePersistentScroll";
import {
  audioOptions,
  codecOptions,
  outputExtensions,
  type FileItem,
  parallelProcessModes,
  parallelSegmentOptions,
  type ProcessStatus,
  upscaleTargets,
} from "./data/dashboard";
import "./styles/globals.css";

type QueueSortField = "name" | "modifiedAt" | "duration";
type QueueSortDirection = "asc" | "desc";
const INTERNAL_ENGINE_MODE = "AI 전용";
const UI_STATE_CACHE_KEY = "dashboard-ui-state";

function readCachedUiState() {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const rawValue = window.sessionStorage.getItem(UI_STATE_CACHE_KEY);
    if (!rawValue) {
      return null;
    }

    const parsed = JSON.parse(rawValue);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedUiState(value: Record<string, unknown>) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.setItem(UI_STATE_CACHE_KEY, JSON.stringify(value));
  } catch {}
}

function parseDurationToSeconds(duration: string | null | undefined) {
  if (!duration) {
    return -1;
  }

  const parts = duration.split(":").map((part) => Number(part));

  if (parts.some((part) => !Number.isFinite(part))) {
    return -1;
  }

  if (parts.length === 2) {
    const [minutes, seconds] = parts;
    return minutes * 60 + seconds;
  }

  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts;
    return hours * 3600 + minutes * 60 + seconds;
  }

  return -1;
}

function mergeQueueProcessState(currentFiles: FileItem[], nextFiles: FileItem[]) {
  const nextStatusMap = new Map(nextFiles.map((file) => [file.id, file.processStatus]));

  return currentFiles.map((file) => ({
    ...file,
    processStatus: nextStatusMap.get(file.id) ?? file.processStatus,
  }));
}

function reconcileSelectedIds(nextFiles: FileItem[], preferredIds: string[] | null | undefined) {
  const availableIds = new Set(nextFiles.map((file) => file.id));
  const preservedIds = (preferredIds ?? []).filter((id) => availableIds.has(id));

  if (preservedIds.length > 0) {
    return preservedIds;
  }

  return [];
}

function applyDashboardQueueState(
  state: DashboardQueueState,
  setQueueFiles: Dispatch<SetStateAction<FileItem[]>>,
  setQueueMeta: Dispatch<
    SetStateAction<{
      queueFileIds: string[];
      currentFileId: string | null;
      currentStageLabel: string;
      currentFileProgress: number;
      currentStageIndex: number;
      totalStages: number;
      overallProgress: number;
      estimatedRemainingLabel: string;
      preview: {
        beforePath: string | null;
        afterPath: string | null;
        beforeVersion: number | null;
        afterVersion: number | null;
        sampleTimeSeconds: number | null;
      };
      stageDetails: Array<{
        label: string;
        status: string;
        routeLabel: string;
        usesRecovery: boolean;
        previewPath: string | null;
      }>;
      stageRuntimeMetrics: {
        currentFrame: number | null;
        totalFrames: number | null;
        fps: number | null;
        remainingLabel: string | null;
      };
      currentIssue:
        | {
            userMessage: string;
            diagnosticMessage: string;
          }
        | null;
    }>
  >,
) {
  setQueueFiles((current) => mergeQueueProcessState(current, state.files as FileItem[]));
  setQueueMeta({
    queueFileIds: state.queueFileIds ?? [],
    currentFileId: state.currentFileId,
    currentStageLabel: state.currentStageLabel,
    currentFileProgress: state.currentFileProgress,
    currentStageIndex: state.currentStageIndex ?? 0,
    totalStages: state.totalStages ?? 0,
    overallProgress: state.overallProgress,
    estimatedRemainingLabel: state.estimatedRemainingLabel,
    elapsedTotalLabel: state.elapsedTotalLabel,
    preview: state.preview,
    stageDetails: state.stageDetails,
    stageRuntimeMetrics: state.stageRuntimeMetrics,
    currentIssue: state.currentIssue,
  });
}

function buildOptimisticStartState(
  queueFiles: FileItem[],
  selectedIds: string[],
  currentIssue: {
    userMessage: string;
    diagnosticMessage: string;
  } | null,
): DashboardQueueState {
  const selectedSet = new Set(selectedIds);
  let assignedProcessing = false;

  const nextFiles = queueFiles.map((file) => {
    if (!selectedSet.has(file.id)) {
      return {
        ...file,
        processStatus: file.processStatus === "done" ? "done" : "idle",
      };
    }

    if (!assignedProcessing) {
      assignedProcessing = true;
      return {
        ...file,
        processStatus: "processing",
      };
    }

    return {
      ...file,
      processStatus: "queued",
    };
  });

  return {
    files: nextFiles as DashboardFileItem[],
    queueFileIds: nextFiles.filter((file) => selectedSet.has(file.id)).map((file) => file.id),
    currentFileId: nextFiles.find((file) => file.processStatus === "processing")?.id ?? null,
    currentStageLabel: assignedProcessing ? "작업 시작 요청 중" : "대기",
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
    currentIssue,
    updatedAt: new Date().toISOString(),
  };
}

export default function App() {
  const cachedUiState = readCachedUiState();
  const mainScrollRef = usePersistentScroll<HTMLElement>("dashboard-main");
  const [audioMode, setAudioMode] = useState<(typeof audioOptions)[number]>(
    (cachedUiState?.audioMode as (typeof audioOptions)[number]) ?? "현상 유지",
  );
  const [upscaleTarget, setUpscaleTarget] = useState<(typeof upscaleTargets)[number]>(
    (cachedUiState?.upscaleTarget as (typeof upscaleTargets)[number]) ?? "1440p",
  );
  const [frameInterpolationEnabled, setFrameInterpolationEnabled] = useState(
    Boolean(cachedUiState?.frameInterpolationEnabled),
  );
  const [frameTarget, setFrameTarget] = useState((cachedUiState?.frameTarget as string) ?? "60");
  const [parallelProcessMode, setParallelProcessMode] = useState<(typeof parallelProcessModes)[number]>(
    (cachedUiState?.parallelProcessMode as (typeof parallelProcessModes)[number]) ?? "통짜 처리",
  );
  const [parallelSegmentCount, setParallelSegmentCount] = useState<(typeof parallelSegmentOptions)[number]>(
    (cachedUiState?.parallelSegmentCount as (typeof parallelSegmentOptions)[number]) ?? "2구간",
  );
  const [extension, setExtension] = useState<(typeof outputExtensions)[number]>(
    (cachedUiState?.extension as (typeof outputExtensions)[number]) ?? "MKV",
  );
  const [codec, setCodec] = useState<(typeof codecOptions)[number]>(
    (cachedUiState?.codec as (typeof codecOptions)[number]) ?? "AV1",
  );
  const [previewInterval, setPreviewInterval] = useState(
    (cachedUiState?.previewInterval as string) ?? "10",
  );
  const [queueFiles, setQueueFiles] = useState<FileItem[]>(
    (cachedUiState?.queueFiles as FileItem[]) ?? [],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(
    (cachedUiState?.selectedIds as string[]) ?? [],
  );
  const [selectedFolder, setSelectedFolder] = useState(
    (cachedUiState?.selectedFolder as string) ?? "아직 선택된 작업 폴더가 없습니다.",
  );
  const [scanError, setScanError] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [fileSearchQuery, setFileSearchQuery] = useState("");
  const [sortField, setSortField] = useState<QueueSortField>("name");
  const [sortDirection, setSortDirection] = useState<QueueSortDirection>("asc");
  const [queueMeta, setQueueMeta] = useState({
    queueFileIds: ((cachedUiState?.queueMeta?.queueFileIds as string[]) ?? []) as string[],
    currentFileId: (cachedUiState?.queueMeta?.currentFileId as string | null) ?? null,
    currentStageLabel: (cachedUiState?.queueMeta?.currentStageLabel as string) ?? "대기",
    currentFileProgress: (cachedUiState?.queueMeta?.currentFileProgress as number) ?? 0,
    currentStageIndex: (cachedUiState?.queueMeta?.currentStageIndex as number) ?? 0,
    totalStages: (cachedUiState?.queueMeta?.totalStages as number) ?? 0,
    overallProgress: (cachedUiState?.queueMeta?.overallProgress as number) ?? 0,
    estimatedRemainingLabel: (cachedUiState?.queueMeta?.estimatedRemainingLabel as string) ?? "--:--:--",
    elapsedTotalLabel: (cachedUiState?.queueMeta?.elapsedTotalLabel as string) ?? "--:--:--",
    preview: {
      beforePath: (cachedUiState?.queueMeta?.preview?.beforePath as string | null) ?? null,
      afterPath: (cachedUiState?.queueMeta?.preview?.afterPath as string | null) ?? null,
      beforeVersion: (cachedUiState?.queueMeta?.preview?.beforeVersion as number | null) ?? null,
      afterVersion: (cachedUiState?.queueMeta?.preview?.afterVersion as number | null) ?? null,
      sampleTimeSeconds: (cachedUiState?.queueMeta?.preview?.sampleTimeSeconds as number | null) ?? null,
    },
    stageDetails: ((cachedUiState?.queueMeta?.stageDetails as Array<{
      label: string;
      status: string;
      routeLabel: string;
      usesRecovery: boolean;
      previewPath: string | null;
    }>) ?? []) as Array<{
      label: string;
      status: string;
      routeLabel: string;
      usesRecovery: boolean;
      previewPath: string | null;
    }>,
    stageRuntimeMetrics: {
      currentFrame: (cachedUiState?.queueMeta?.stageRuntimeMetrics?.currentFrame as number | null) ?? null,
      totalFrames: (cachedUiState?.queueMeta?.stageRuntimeMetrics?.totalFrames as number | null) ?? null,
      fps: (cachedUiState?.queueMeta?.stageRuntimeMetrics?.fps as number | null) ?? null,
      remainingLabel:
        (cachedUiState?.queueMeta?.stageRuntimeMetrics?.remainingLabel as string | null) ?? null,
    },
    currentIssue: (cachedUiState?.queueMeta?.currentIssue as
      | {
          userMessage: string;
          diagnosticMessage: string;
        }
      | null) ?? null,
  });
  const [gpuStatus, setGpuStatus] = useState<DashboardGpuStatus>({
    available: (cachedUiState?.gpuStatus?.available as boolean) ?? false,
    provider: (cachedUiState?.gpuStatus?.provider as string) ?? "unavailable",
    gpuName:
      (cachedUiState?.gpuStatus?.gpuName as string) ?? "GPU 정보를 확인할 수 없습니다.",
    usageMb: (cachedUiState?.gpuStatus?.usageMb as number | null) ?? null,
    totalMb: (cachedUiState?.gpuStatus?.totalMb as number | null) ?? null,
    safeLimitMb: (cachedUiState?.gpuStatus?.safeLimitMb as number) ?? 10 * 1024,
    safeRemainingMb: (cachedUiState?.gpuStatus?.safeRemainingMb as number | null) ?? null,
    usagePercentOfSafe: (cachedUiState?.gpuStatus?.usagePercentOfSafe as number) ?? 0,
    utilizationPercent: (cachedUiState?.gpuStatus?.utilizationPercent as number | null) ?? null,
    temperatureC: (cachedUiState?.gpuStatus?.temperatureC as number | null) ?? null,
    statusTone:
      (cachedUiState?.gpuStatus?.statusTone as DashboardGpuStatus["statusTone"]) ?? "slate",
    statusLabel: (cachedUiState?.gpuStatus?.statusLabel as string) ?? "확인 불가",
    updatedAt: (cachedUiState?.gpuStatus?.updatedAt as string) ?? new Date().toISOString(),
  });

  useEffect(() => {
    let disposed = false;

    const loadDashboardSettings = async () => {
      const settings = await window.electronAPI.loadDashboardSettings();
      const nextGpuStatus = await window.electronAPI.getDashboardGpuStatus();

      if (disposed) {
        return;
      }

      setAudioMode(settings.audioMode as (typeof audioOptions)[number]);
      setUpscaleTarget(settings.upscaleTarget as (typeof upscaleTargets)[number]);
      setFrameInterpolationEnabled(settings.frameInterpolationEnabled);
      setFrameTarget(settings.frameTarget);
      setParallelProcessMode(settings.parallelProcessMode as (typeof parallelProcessModes)[number]);
      setParallelSegmentCount(settings.parallelSegmentCount as (typeof parallelSegmentOptions)[number]);
      setExtension(settings.extension as (typeof outputExtensions)[number]);
      setCodec(settings.codec as (typeof codecOptions)[number]);
      setPreviewInterval(settings.previewInterval);
      setGpuStatus(nextGpuStatus);

      const queueState = await window.electronAPI.getDashboardQueueState();

      if (!disposed) {
        applyDashboardQueueState(queueState, setQueueFiles, setQueueMeta);
      }

      if (settings.lastSourceDirectory) {
        const scanResult = await window.electronAPI.scanVideoFolder(settings.lastSourceDirectory);

        if (!disposed) {
          if (scanResult.ok && scanResult.folderPath) {
            setSelectedFolder(scanResult.folderPath);
            setQueueFiles(scanResult.files);
            setSelectedIds((current) =>
              reconcileSelectedIds(
                scanResult.files,
                settings.lastSourceDirectory === scanResult.folderPath
                  ? current.length
                    ? current
                    : ((cachedUiState?.selectedIds as string[]) ?? [])
                  : null,
              ),
            );
            setScanError(null);
          } else {
            setSelectedFolder(settings.lastSourceDirectory);
            setQueueFiles([]);
            setSelectedIds([]);
            setScanError(scanResult.error ?? "이전 작업 폴더를 다시 불러오지 못했습니다.");
          }
        }
      }

      if (!disposed) {
        setIsHydrated(true);
      }
    };

    void loadDashboardSettings();

    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    writeCachedUiState({
      audioMode,
      upscaleTarget,
      frameInterpolationEnabled,
      frameTarget,
      parallelProcessMode,
      parallelSegmentCount,
      extension,
      codec,
      previewInterval,
      queueFiles,
      selectedIds,
      selectedFolder,
      queueMeta,
      gpuStatus,
    });
  }, [
    audioMode,
    upscaleTarget,
    frameInterpolationEnabled,
    frameTarget,
    parallelProcessMode,
    parallelSegmentCount,
    extension,
    codec,
    previewInterval,
    queueFiles,
    selectedIds,
    selectedFolder,
    queueMeta,
    gpuStatus,
  ]);

  useEffect(() => {
    let disposed = false;

    const syncGpuStatus = async () => {
      const nextGpuStatus = await window.electronAPI.getDashboardGpuStatus();
      if (!disposed) {
        setGpuStatus(nextGpuStatus);
      }
    };

    void syncGpuStatus();
    const interval = window.setInterval(() => {
      void syncGpuStatus();
    }, 1000);

    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onDashboardQueueStateChanged((state) => {
      applyDashboardQueueState(state, setQueueFiles, setQueueMeta);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void window.electronAPI.saveDashboardSettings({
      audioMode,
      upscaleTarget,
      frameInterpolationEnabled,
      frameTarget,
      parallelProcessMode,
      parallelSegmentCount,
      extension,
      codec,
      previewInterval,
      lastSourceDirectory:
        selectedFolder !== "아직 선택된 작업 폴더가 없습니다." ? selectedFolder : null,
    });
  }, [
    audioMode,
    upscaleTarget,
    frameInterpolationEnabled,
    frameTarget,
    parallelProcessMode,
    parallelSegmentCount,
    extension,
    codec,
    previewInterval,
    selectedFolder,
    isHydrated,
  ]);

  const selectedFiles = useMemo(
    () => queueFiles.filter((item) => selectedIds.includes(item.id)),
    [queueFiles, selectedIds],
  );

  const visibleQueueFiles = useMemo(() => {
    const normalizedQuery = fileSearchQuery.trim().toLocaleLowerCase();
    const filteredQueue = normalizedQuery
      ? queueFiles.filter((file) => file.name.toLocaleLowerCase().includes(normalizedQuery))
      : queueFiles;

    const sortedQueue = [...filteredQueue].sort((a, b) => {
      let comparison = 0;

      if (sortField === "modifiedAt") {
        const left = a.modifiedAt ? Date.parse(a.modifiedAt) : -1;
        const right = b.modifiedAt ? Date.parse(b.modifiedAt) : -1;
        comparison = left - right;
      } else if (sortField === "duration") {
        comparison = parseDurationToSeconds(a.duration) - parseDurationToSeconds(b.duration);
      } else {
        comparison = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      }

      if (comparison === 0) {
        comparison = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      }

      return sortDirection === "asc" ? comparison : -comparison;
    });

    return sortedQueue;
  }, [fileSearchQuery, queueFiles, selectedIds, sortDirection, sortField]);

  const handlePickFolder = async () => {
    const result = await window.electronAPI.pickVideoFolder();

    if (result.canceled) {
      return;
    }

    if (!result.ok) {
      setScanError(result.error ?? "폴더를 스캔하지 못했습니다.");
      if (result.folderPath) {
        setSelectedFolder(result.folderPath);
      }
      return;
    }

    if (result.folderPath) {
      setSelectedFolder(result.folderPath);
    }

    setScanError(null);
    setQueueFiles(result.files);
    setSelectedIds([]);
    await window.electronAPI.saveDashboardSettings({
      lastSourceDirectory: result.folderPath,
    });
  };

  const handleRefreshFileList = async () => {
    if (selectedFolder === "아직 선택된 작업 폴더가 없습니다.") {
      return;
    }

    const result = await window.electronAPI.scanVideoFolder(selectedFolder);

    if (!result.ok) {
      setScanError(result.error ?? "파일 리스트를 새로고침하지 못했습니다.");
      return;
    }

    if (result.folderPath) {
      setSelectedFolder(result.folderPath);
    }

    setScanError(null);
    setQueueFiles(result.files);
    setSelectedIds((current) => reconcileSelectedIds(result.files, current));
  };

  const processingFile =
    queueFiles.find((file) => file.processStatus === "processing") ??
    queueFiles.find((file) => file.processStatus === "paused") ??
    queueFiles.find((file) => file.processStatus === "queued") ??
    queueFiles.find((file) => selectedIds.includes(file.id)) ??
    null;
  const isQueueActive =
    isHydrated &&
    queueMeta.queueFileIds.length > 0 &&
    queueFiles.some((file) => ["queued", "processing", "paused"].includes(file.processStatus));
  const currentFileLabel = processingFile?.name ?? "대기 중";
  const currentProcessStatus: ProcessStatus = processingFile?.processStatus ?? "idle";
  const queueScopeFiles = queueFiles.filter(
    (file) =>
      queueMeta.queueFileIds.includes(file.id) ||
      file.processStatus === "queued" ||
      file.processStatus === "processing" ||
      file.processStatus === "paused" ||
      file.processStatus === "done" ||
      file.processStatus === "failed",
  );
  const completedCount = queueScopeFiles.filter((file) => file.processStatus === "done").length;
  const failedCount = queueScopeFiles.filter((file) => file.processStatus === "failed").length;
  const queueTotal = queueScopeFiles.length;
  const queuedCount = queueScopeFiles.filter((file) => file.processStatus === "queued").length;
  const currentRunningStage =
    queueMeta.stageDetails.find((stage) => stage.status === "running") ??
    [...queueMeta.stageDetails].reverse().find((stage) => stage.status === "done") ??
    null;
  const currentAdapterLabel = currentRunningStage?.routeLabel ?? "대기";
  const currentPipelineHint = currentRunningStage
    ? `${currentRunningStage.label} 단계를 처리 중입니다.`
    : "아직 실행된 작업은 없으며, 시작 후 오디오 추출, AI 업스케일, 최종 인코드/병합 순서로 처리합니다.";

  const handleStartQueue = async () => {
    const optimisticState = buildOptimisticStartState(queueFiles, selectedIds, null);
    applyDashboardQueueState(optimisticState, setQueueFiles, setQueueMeta);

    try {
      const nextState = await window.electronAPI.startDashboardQueue({
        selectedIds,
        workflow: {
          audioMode,
          upscaleTarget,
          frameInterpolationEnabled,
          upscaleEngineMode: INTERNAL_ENGINE_MODE,
          interpolationEngineMode: INTERNAL_ENGINE_MODE,
          parallelProcessMode,
          parallelSegmentCount,
          frameTarget,
          extension,
          codec,
          previewInterval,
        },
      });
      applyDashboardQueueState(nextState, setQueueFiles, setQueueMeta);
    } catch (error) {
      applyDashboardQueueState(
        buildOptimisticStartState(queueFiles, [], {
          userMessage: "작업 시작 요청 중 문제가 발생했습니다.",
          diagnosticMessage: error instanceof Error ? error.message : "dashboard_start_ipc_failed",
        }),
        setQueueFiles,
        setQueueMeta,
      );
    }
  };

  const handlePauseQueue = async () => {
    const nextState = await window.electronAPI.pauseDashboardQueue();
    applyDashboardQueueState(nextState, setQueueFiles, setQueueMeta);
  };

  const handleResumeQueue = async () => {
    const nextState = await window.electronAPI.resumeDashboardQueue();
    applyDashboardQueueState(nextState, setQueueFiles, setQueueMeta);
  };

  const handleCancelQueue = async () => {
    const nextState = await window.electronAPI.cancelDashboardQueue();
    applyDashboardQueueState(nextState, setQueueFiles, setQueueMeta);
  };

  const toggleSelection = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const allSelected = queueFiles.length > 0 && selectedIds.length === queueFiles.length;

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? [] : queueFiles.map((file) => file.id));
  };

  useEffect(() => {
    if (!queueFiles.length) {
      setSelectedIds([]);
    }
  }, [queueFiles]);

  return (
    <div className="h-full overflow-hidden bg-[radial-gradient(circle_at_top,#39547f_0%,#182741_22%,#0a1220_56%,#07101c_100%)] text-slate-100">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.03),transparent_16%,transparent_82%,rgba(255,255,255,0.02))]" />
      <div className="absolute left-[-10%] top-[-12%] h-[38rem] w-[38rem] rounded-full bg-sky-400/10 blur-[140px]" />
      <div className="absolute right-[-8%] top-[10%] h-[28rem] w-[28rem] rounded-full bg-cyan-300/10 blur-[130px]" />
      <div className="absolute bottom-[-22%] left-[34%] h-[30rem] w-[30rem] rounded-full bg-blue-500/10 blur-[150px]" />

      <div className="relative flex h-full flex-col">
        <WindowChrome />

        <div className="flex min-h-0 flex-1 gap-5 p-5">
          <WorkflowSidebar
            audioMode={audioMode}
            upscaleTarget={upscaleTarget}
            frameInterpolationEnabled={frameInterpolationEnabled}
            frameTarget={frameTarget}
            parallelProcessMode={parallelProcessMode}
            parallelSegmentCount={parallelSegmentCount}
            extension={extension}
            codec={codec}
            previewInterval={previewInterval}
            selectedFileCount={selectedFiles.length}
            canStartQueue={selectedIds.length > 0}
            isQueueActive={isQueueActive}
            onStartQueue={handleStartQueue}
            onCancelQueue={handleCancelQueue}
            onAudioModeChange={setAudioMode}
            onUpscaleTargetChange={setUpscaleTarget}
            onFrameInterpolationToggle={() => setFrameInterpolationEnabled((current) => !current)}
            onFrameTargetChange={setFrameTarget}
            onParallelProcessModeChange={setParallelProcessMode}
            onParallelSegmentCountChange={setParallelSegmentCount}
            onExtensionChange={setExtension}
            onCodecChange={setCodec}
            onPreviewIntervalChange={setPreviewInterval}
          />

          <main ref={mainScrollRef} className="min-w-0 flex-1 overflow-y-auto pr-1">
            <div className="flex min-h-full flex-col gap-5">
              <section className="grid items-stretch grid-cols-[minmax(0,1fr)_320px] gap-5 2xl:grid-cols-[minmax(0,1fr)_340px]">
                <QueueWorkspace
                  selectedFolder={selectedFolder}
                  scanError={scanError}
                  selectedFilesCount={selectedFiles.length}
                  upscaleTarget={upscaleTarget}
                  extension={extension}
                  codec={codec}
                  frameInterpolationEnabled={frameInterpolationEnabled}
                  frameTarget={frameTarget}
                  parallelProcessMode={parallelProcessMode}
                  parallelSegmentCount={parallelSegmentCount}
                  stageDetails={queueMeta.stageDetails}
                  currentAdapterLabel={currentAdapterLabel}
                  currentPipelineHint={currentPipelineHint}
                  visibleQueueFiles={visibleQueueFiles}
                  selectedIds={selectedIds}
                  allSelected={allSelected}
                  fileSearchQuery={fileSearchQuery}
                  sortField={sortField}
                  sortDirection={sortDirection}
                  onSearchQueryChange={setFileSearchQuery}
                  onSortFieldChange={setSortField}
                  onSortDirectionChange={setSortDirection}
                  onToggleSelectAll={toggleSelectAll}
                  onPickFolder={handlePickFolder}
                  onRefreshFileList={handleRefreshFileList}
                  onToggleSelection={toggleSelection}
                />
                <ControlTowerPanel
                  previewInterval={previewInterval}
                  queueTotal={queueTotal}
                  queuedCount={queuedCount}
                  completedCount={completedCount}
                  failedCount={failedCount}
                  currentFileName={currentFileLabel}
                  currentProcessStatus={currentProcessStatus}
                  currentStageLabel={queueMeta.currentStageLabel}
                  currentIssue={queueMeta.currentIssue}
                  overallProgress={queueMeta.overallProgress}
                  estimatedRemainingLabel={queueMeta.estimatedRemainingLabel}
                  elapsedTotalLabel={queueMeta.elapsedTotalLabel}
                  stageDetails={queueMeta.stageDetails}
                  stageRuntimeMetrics={queueMeta.stageRuntimeMetrics}
                  gpuStatus={gpuStatus}
                  onPauseQueue={handlePauseQueue}
                  onResumeQueue={handleResumeQueue}
                />
              </section>

              <PreviewPanels
                previewInterval={previewInterval}
                upscaleTarget={upscaleTarget}
                extension={extension}
                codec={codec}
                beforePreviewPath={queueMeta.preview.beforePath}
                afterPreviewPath={queueMeta.preview.afterPath}
                beforePreviewVersion={queueMeta.preview.beforeVersion}
                afterPreviewVersion={queueMeta.preview.afterVersion}
                sampleTimeSeconds={queueMeta.preview.sampleTimeSeconds}
                currentAdapterLabel={currentAdapterLabel}
                currentStageLabel={queueMeta.currentStageLabel}
              />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
