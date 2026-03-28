export type ProcessStatus = "idle" | "queued" | "processing" | "paused" | "done" | "failed";

export type FileItem = {
  id: string;
  name: string;
  path?: string;
  extension?: string;
  sizeBytes?: number;
  modifiedAt?: string;
  duration: string | null;
  resolution: string | null;
  processStatus: ProcessStatus;
};

export const queueFiles: FileItem[] = [
  { id: "mock-1", name: "Nadia_EP01.mkv", duration: "24:12", resolution: "1080p", processStatus: "processing" },
  { id: "mock-2", name: "Nadia_EP02.mkv", duration: "24:08", resolution: "1080p", processStatus: "queued" },
  { id: "mock-3", name: "Nadia_EP03.mkv", duration: "24:10", resolution: "1080p", processStatus: "queued" },
  { id: "mock-4", name: "Nadia_EP04.mkv", duration: "24:09", resolution: "1080p", processStatus: "done" },
];

export const audioOptions = ["현상 유지", "음질 보완", "노이즈 개선", "음질 보완 + 노이즈 개선"] as const;
export const upscaleTargets = ["720p", "1080p", "1440p", "4K"] as const;
export const outputExtensions = ["MP4", "MKV", "MPEG"] as const;
export const codecOptions = ["AV1"] as const;
export const upscaleEngineModes = ["AI 전용"] as const;
export const interpolationEngineModes = ["AI 전용"] as const;
export const parallelProcessModes = ["통짜 처리", "병렬 복수 처리"] as const;
export const parallelSegmentOptions = ["2구간", "3구간", "4구간"] as const;
