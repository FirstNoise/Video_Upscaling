export {};

interface DashboardFileItem {
  id: string;
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: string;
  duration: string | null;
  resolution: string | null;
  processStatus: "idle" | "queued" | "processing" | "paused" | "done" | "failed";
}

interface DashboardScanResult {
  ok: boolean;
  canceled?: boolean;
  error: string | null;
  folderPath: string | null;
  files: DashboardFileItem[];
  scannedAt?: string;
}

interface DashboardSettingsState {
  outputDirectory: string | null;
  lastSourceDirectory: string | null;
  residentModelCount: number;
  audioMode: string;
  upscaleTarget: string;
  frameInterpolationEnabled: boolean;
  upscaleEngineMode: string;
  interpolationEngineMode: string;
  parallelProcessMode: string;
  parallelSegmentCount: string;
  frameTarget: string;
  extension: string;
  codec: string;
  previewInterval: string;
  resolvedOutputDirectory: string;
  usesDefaultOutputDirectory: boolean;
}

interface DashboardQueueState {
  files: DashboardFileItem[];
  queueFileIds: string[];
  currentFileId: string | null;
  currentStageLabel: string;
  currentFileProgress: number;
  currentStageIndex: number;
  totalStages: number;
  overallProgress: number;
  estimatedRemainingLabel: string;
  elapsedTotalLabel: string;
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
  stageDiagnostics: Array<{
    label: string;
    status: string;
    adapter: string;
    previewPath: string | null;
  }>;
  stageRuntimeMetrics: {
    currentFrame: number | null;
    totalFrames: number | null;
    fps: number | null;
    remainingLabel: string | null;
  };
  currentIssue: {
    userMessage: string;
    diagnosticMessage: string;
  } | null;
  updatedAt: string;
}

interface DashboardGpuStatus {
  available: boolean;
  provider: string;
  gpuName: string;
  usageMb: number | null;
  totalMb: number | null;
  safeLimitMb: number;
  safeRemainingMb: number | null;
  usagePercentOfSafe: number;
  utilizationPercent: number | null;
  temperatureC: number | null;
  statusTone: "sky" | "slate" | "emerald" | "amber" | "rose";
  statusLabel: string;
  updatedAt: string;
}

declare global {
  interface Window {
    electronAPI: {
      minimize: () => void;
      close: () => void;
      maximize: () => Promise<void>;
      unmaximize: () => Promise<void>;
      isMaximized: () => Promise<boolean>;
      onMaximizedStateChanged: (callback: (isMaximized: boolean) => void) => () => void;
      openSettingsWindow: () => void;
      pickFolder: () => Promise<string | null>;
      pickVideoFolder: () => Promise<DashboardScanResult>;
      scanVideoFolder: (folderPath: string) => Promise<DashboardScanResult>;
      getDashboardQueueState: () => Promise<DashboardQueueState>;
      getDashboardGpuStatus: () => Promise<DashboardGpuStatus>;
      startDashboardQueue: (payload: {
        selectedIds: string[];
        workflow: {
          audioMode: string;
          upscaleTarget: string;
          frameInterpolationEnabled: boolean;
          upscaleEngineMode: string;
          interpolationEngineMode: string;
          parallelProcessMode: string;
          parallelSegmentCount: string;
          frameTarget: string;
          extension: string;
          codec: string;
          previewInterval: string;
        };
      }) => Promise<DashboardQueueState>;
      pauseDashboardQueue: () => Promise<DashboardQueueState>;
      resumeDashboardQueue: () => Promise<DashboardQueueState>;
      cancelDashboardQueue: () => Promise<DashboardQueueState>;
      loadDashboardSettings: () => Promise<DashboardSettingsState>;
      saveDashboardSettings: (settings: {
        outputDirectory?: string | null;
        lastSourceDirectory?: string | null;
        residentModelCount?: number;
        audioMode?: string;
        upscaleTarget?: string;
        frameInterpolationEnabled?: boolean;
        upscaleEngineMode?: string;
        interpolationEngineMode?: string;
        parallelProcessMode?: string;
        parallelSegmentCount?: string;
        frameTarget?: string;
        extension?: string;
        codec?: string;
        previewInterval?: string;
      }) => Promise<DashboardSettingsState>;
      onDashboardSettingsChanged: (callback: (settings: DashboardSettingsState) => void) => () => void;
      onDashboardQueueStateChanged: (callback: (state: DashboardQueueState) => void) => () => void;
      reloadMain: () => void;
    };
  }
}

declare module "react" {
  interface CSSProperties {
    WebkitAppRegion?: "drag" | "no-drag";
  }
}
