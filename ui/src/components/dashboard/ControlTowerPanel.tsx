import type { ProcessStatus } from "../../data/dashboard";
import { MetricCard } from "./MetricCard";
import { StatusBadge } from "./StatusBadge";

type ControlTowerPanelProps = {
  previewInterval: string;
  queueTotal: number;
  queuedCount: number;
  completedCount: number;
  failedCount: number;
  currentFileName: string;
  currentProcessStatus: ProcessStatus;
  currentStageLabel: string;
  currentIssue: {
    userMessage: string;
    diagnosticMessage: string;
  } | null;
  overallProgress: number;
  estimatedRemainingLabel: string;
  elapsedTotalLabel: string;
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
  gpuStatus: DashboardGpuStatus;
  onPauseQueue: () => void;
  onResumeQueue: () => void;
};

export function ControlTowerPanel({
  previewInterval,
  queueTotal,
  queuedCount,
  completedCount,
  failedCount,
  currentFileName,
  currentProcessStatus,
  currentStageLabel,
  currentIssue,
  overallProgress,
  estimatedRemainingLabel,
  elapsedTotalLabel,
  stageDetails,
  stageRuntimeMetrics,
  gpuStatus,
  onPauseQueue,
  onResumeQueue,
}: ControlTowerPanelProps) {
  const currentStageDescription =
    currentProcessStatus === "processing"
      ? `${currentStageLabel} 단계를 실제 런타임 기준으로 진행 중입니다.`
      : currentProcessStatus === "paused"
      ? `${currentStageLabel} 단계에서 일시정지된 상태입니다.`
      : currentProcessStatus === "done"
      ? "선택된 큐 작업이 완료되었습니다."
      : currentProcessStatus === "failed"
      ? "현재 파일 작업이 중단되어 원인을 확인해야 합니다."
      : "선택된 파일 기준 큐 상태를 준비 중입니다.";
  const currentStatusLabel =
    currentProcessStatus === "processing"
      ? "작업 중"
      : currentProcessStatus === "paused"
      ? "일시정지"
      : currentProcessStatus === "queued"
      ? "대기 중"
      : currentProcessStatus === "done"
      ? "완료"
      : currentProcessStatus === "failed"
      ? "실패"
      : "준비됨";

  const currentStatusTone =
    currentProcessStatus === "processing"
      ? "sky"
      : currentProcessStatus === "paused"
      ? "amber"
      : currentProcessStatus === "done"
      ? "emerald"
      : currentProcessStatus === "failed"
      ? "rose"
      : "slate";
  const usageLabel =
    gpuStatus.usageMb != null ? `${(gpuStatus.usageMb / 1024).toFixed(1)}GB` : "확인 중";
  const safeRemainingLabel =
    gpuStatus.safeRemainingMb != null ? `${(gpuStatus.safeRemainingMb / 1024).toFixed(1)}GB` : "확인 중";
  const safeLimitLabel = `${(gpuStatus.safeLimitMb / 1024).toFixed(0)}GB`;
  const runtimeProgressLabel =
    stageRuntimeMetrics.currentFrame != null && stageRuntimeMetrics.totalFrames != null
      ? `${stageRuntimeMetrics.currentFrame.toLocaleString()} / ${stageRuntimeMetrics.totalFrames.toLocaleString()} frames`
      : "프레임 진행률 확인 중";
  const runtimeSpeedLabel =
    stageRuntimeMetrics.fps != null ? `${stageRuntimeMetrics.fps.toFixed(2)} fps` : "속도 확인 중";
  const runtimeEtaLabel = stageRuntimeMetrics.remainingLabel ?? estimatedRemainingLabel;
  const timeSummaryLabel =
    currentProcessStatus === "done"
      ? `총 소요 시간 ${elapsedTotalLabel}`
      : `예상 남은 시간 ${runtimeEtaLabel}`;
  const progressBarWidth = Math.max(0, Math.min(100, overallProgress));
  const progressLabel = `${overallProgress.toFixed(3)}%`;
  const stageProgressPercent =
    stageRuntimeMetrics.currentFrame != null &&
    stageRuntimeMetrics.totalFrames != null &&
    stageRuntimeMetrics.totalFrames > 0
      ? (stageRuntimeMetrics.currentFrame / stageRuntimeMetrics.totalFrames) * 100
      : null;
  const shouldMarqueeFileName = currentFileName.length > 24;

  return (
    <div className="relative h-full overflow-hidden rounded-[30px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(17,39,65,0.88),rgba(11,19,34,0.96))] p-5 shadow-[0_30px_70px_rgba(0,0,0,0.26)] backdrop-blur-xl">
      <div className="absolute right-[-16%] top-[10%] h-48 w-48 rounded-full bg-cyan-300/8 blur-3xl" />
      <div className="text-[11px] uppercase tracking-[0.3em] text-slate-400">Current Control Tower</div>
      <h2 className="mt-2 text-2xl font-semibold text-white">작업 요약</h2>
      <p className="mt-2 text-sm leading-6 text-slate-300/75">현재 처리 파일과 큐 상태를 한 곳에서 확인합니다.</p>

      <div className="mt-5 min-h-[21rem] rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(24,114,173,0.34),rgba(15,50,79,0.42))] p-4 shadow-[0_16px_38px_rgba(14,165,233,0.12)]">
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs uppercase tracking-[0.18em] text-sky-200">Current File</div>
            <StatusBadge label={currentStatusLabel} tone={currentStatusTone} />
          </div>
          <div className="min-w-0">
            <div className="overflow-hidden">
              <div
                className={`text-[1.65rem] font-semibold leading-[1.3] text-white ${
                  shouldMarqueeFileName ? "dashboard-marquee" : "truncate whitespace-nowrap"
                }`}
                title={currentFileName}
              >
                {shouldMarqueeFileName ? (
                  <div className="dashboard-marquee-track">
                    <span>{currentFileName}</span>
                    <span aria-hidden="true">{currentFileName}</span>
                  </div>
                ) : (
                  currentFileName
                )}
              </div>
            </div>
            <div className="mt-1 text-sm leading-6 text-slate-200">{currentStageDescription}</div>
          </div>
        </div>
        <div className="mt-6 h-3 overflow-hidden rounded-full bg-slate-900/70">
          <div
            className="h-full rounded-full bg-[linear-gradient(90deg,#38bdf8,#60a5fa)] transition-[width] duration-500"
            style={{ width: `${progressBarWidth}%` }}
          />
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-slate-300">
          <span>전체 진행률 {progressLabel}</span>
          <span>{timeSummaryLabel}</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-300">
          <div className="rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2 backdrop-blur-md">
            <div className="text-slate-400">현재 단계</div>
            <div className="mt-1 font-medium text-slate-100">{currentStageLabel}</div>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2 backdrop-blur-md">
            <div className="text-slate-400">리뷰 주기</div>
            <div className="mt-1 font-medium text-slate-100">{previewInterval}초마다 캡처</div>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-slate-300">
          <div className="rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2 backdrop-blur-md">
            <div className="text-slate-400">실시간 처리량</div>
            <div className="mt-1 font-medium text-slate-100">{runtimeProgressLabel}</div>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2 backdrop-blur-md">
            <div className="text-slate-400">실시간 속도</div>
            <div className="mt-1 font-medium text-slate-100">{runtimeSpeedLabel}</div>
          </div>
        </div>
        <div className="mt-3 rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2 text-xs text-slate-300 backdrop-blur-md">
          <div className="text-slate-400">현재 단계 진행률</div>
          <div className="mt-1 font-medium text-slate-100">
            {stageProgressPercent != null ? `${stageProgressPercent.toFixed(3)}%` : "단계 진행률 확인 중"}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <StatusBadge label="자동 처리" tone="sky" />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <MetricCard label="전체 큐" value={`${queueTotal}개`} accent="slate" />
        <MetricCard label="대기 중" value={`${queuedCount}개`} accent="slate" />
        <MetricCard label="완료" value={`${completedCount}개`} tone="text-emerald-200" accent="emerald" />
        <MetricCard label="중단" value={`${failedCount}개`} tone="text-rose-100" accent="slate" />
      </div>

      {currentIssue ? (
        <div className="mt-5 rounded-[24px] border border-rose-300/15 bg-rose-400/10 p-4">
          <div className="text-sm font-semibold text-rose-50">중단 사유</div>
          <div className="mt-2 text-sm leading-6 text-rose-100/90">{currentIssue.userMessage}</div>
          <div className="mt-4 rounded-2xl border border-rose-200/10 bg-black/15 px-3 py-3">
            <div className="text-[11px] uppercase tracking-[0.18em] text-rose-200/70">Diagnostic</div>
            <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[12px] leading-5 text-rose-50/90">
              {currentIssue.diagnosticMessage}
            </pre>
          </div>
        </div>
      ) : null}

      <div className="mt-5 rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.02))] p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-white">단계 실행 흐름</div>
            <div className="mt-1 text-xs text-slate-400">실제 실행 어댑터 기준 상태를 반영합니다.</div>
          </div>
          <div className="text-xs text-slate-500">{stageDetails.length}단계</div>
        </div>

        <div className="mt-4 space-y-2">
          {stageDetails.length > 0 ? (
            stageDetails.map((stage) => (
              <div
                key={`${stage.label}-${stage.status}-${stage.routeLabel}`}
                className="rounded-2xl border border-white/[0.08] bg-slate-950/25 px-3 py-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-100">{stage.label}</div>
                    <div className="mt-1 text-[11px] uppercase tracking-[0.16em] text-slate-500">
                      {stage.routeLabel}
                    </div>
                  </div>
                  <StatusBadge
                    label={
                      stage.status === "done"
                        ? "완료"
                        : stage.status === "running"
                        ? "작업 중"
                        : "대기"
                    }
                    tone={stage.status === "done" ? "emerald" : stage.status === "running" ? "sky" : "slate"}
                  />
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-2xl border border-dashed border-white/[0.08] px-3 py-4 text-sm text-slate-400">
              아직 시작된 단계 정보가 없습니다.
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.03))] p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-white">GPU / VRAM 상태</div>
            <div className="mt-1 text-xs leading-5 text-slate-400">
              {gpuStatus.available
                ? `${gpuStatus.gpuName} 기준으로 메모리 점유를 추적합니다.`
                : "GPU 정보를 불러오지 못해 현재는 실측값을 표시하지 못합니다."}
            </div>
          </div>
          <StatusBadge label={gpuStatus.statusLabel} tone={gpuStatus.statusTone} />
        </div>

        <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-900/70">
          <div
            className={`h-full rounded-full ${
              gpuStatus.statusTone === "rose"
                ? "bg-[linear-gradient(90deg,#fb7185,#f97316)]"
                : gpuStatus.statusTone === "amber"
                ? "bg-[linear-gradient(90deg,#fbbf24,#38bdf8)]"
                : "bg-[linear-gradient(90deg,#22c55e,#38bdf8)]"
            }`}
            style={{ width: `${gpuStatus.usagePercentOfSafe}%` }}
          />
        </div>
        <div className="mt-3 flex items-center justify-between text-sm text-slate-300">
          <span>현재 사용량 {usageLabel}</span>
          <span>Safe 잔여 {safeRemainingLabel}</span>
        </div>
        <div className="mt-4 rounded-2xl border border-white/[0.08] bg-slate-950/35 px-3 py-3 text-xs leading-5 text-slate-300">
          Safe limit {safeLimitLabel}
          {gpuStatus.utilizationPercent != null ? ` · GPU 사용률 ${gpuStatus.utilizationPercent}%` : ""}
          {gpuStatus.temperatureC != null ? ` · 온도 ${gpuStatus.temperatureC}°C` : ""}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onPauseQueue}
            className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.03))] px-4 py-3 text-sm font-medium text-slate-100 transition hover:bg-white/10"
          >
            일시정지
          </button>
          <button
            type="button"
            onClick={onResumeQueue}
            className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,rgba(56,189,248,0.18),rgba(37,99,235,0.16))] px-4 py-3 text-sm font-medium text-sky-100 transition hover:brightness-110"
          >
            재개
          </button>
        </div>
      </div>
    </div>
  );
}
