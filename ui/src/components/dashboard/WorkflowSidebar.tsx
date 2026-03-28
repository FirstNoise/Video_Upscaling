import {
  audioOptions,
  codecOptions,
  outputExtensions,
  parallelProcessModes,
  parallelSegmentOptions,
  upscaleTargets,
} from "../../data/dashboard";
import { usePersistentScroll } from "../../hooks/usePersistentScroll";
import { SectionEyebrow } from "./SectionEyebrow";
import { SidebarSection } from "./SidebarSection";
import { SidebarSelect } from "./SidebarSelect";

type WorkflowSidebarProps = {
  audioMode: (typeof audioOptions)[number];
  upscaleTarget: (typeof upscaleTargets)[number];
  frameInterpolationEnabled: boolean;
  frameTarget: string;
  parallelProcessMode: (typeof parallelProcessModes)[number];
  parallelSegmentCount: (typeof parallelSegmentOptions)[number];
  extension: (typeof outputExtensions)[number];
  codec: (typeof codecOptions)[number];
  previewInterval: string;
  selectedFileCount: number;
  canStartQueue: boolean;
  isQueueActive: boolean;
  onStartQueue: () => void;
  onCancelQueue: () => void;
  onAudioModeChange: (value: (typeof audioOptions)[number]) => void;
  onUpscaleTargetChange: (value: (typeof upscaleTargets)[number]) => void;
  onFrameInterpolationToggle: () => void;
  onFrameTargetChange: (value: string) => void;
  onParallelProcessModeChange: (value: (typeof parallelProcessModes)[number]) => void;
  onParallelSegmentCountChange: (value: (typeof parallelSegmentOptions)[number]) => void;
  onExtensionChange: (value: (typeof outputExtensions)[number]) => void;
  onCodecChange: (value: (typeof codecOptions)[number]) => void;
  onPreviewIntervalChange: (value: string) => void;
};

export function WorkflowSidebar({
  audioMode,
  upscaleTarget,
  frameInterpolationEnabled,
  frameTarget,
  parallelProcessMode,
  parallelSegmentCount,
  extension,
  codec,
  previewInterval,
  selectedFileCount,
  canStartQueue,
  isQueueActive,
  onStartQueue,
  onCancelQueue,
  onAudioModeChange,
  onUpscaleTargetChange,
  onFrameInterpolationToggle,
  onFrameTargetChange,
  onParallelProcessModeChange,
  onParallelSegmentCountChange,
  onExtensionChange,
  onCodecChange,
  onPreviewIntervalChange,
}: WorkflowSidebarProps) {
  const sidebarScrollRef = usePersistentScroll<HTMLDivElement>("workflow-sidebar");

  return (
    <aside className="flex min-h-0 w-[350px] shrink-0 flex-col overflow-hidden rounded-[30px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(16,24,39,0.9),rgba(12,20,36,0.97))] p-6 shadow-[0_30px_70px_rgba(0,0,0,0.28)] backdrop-blur-xl 2xl:w-[370px]">
      <div className="flex-none">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.3em] text-sky-300">AI Animation Remastering</div>
            <h1 className="mt-3 text-[1.8rem] font-semibold leading-none text-white">Workflow Settings</h1>
            <p className="mt-3 max-w-[18rem] text-sm leading-6 text-slate-400">
              워크플로우 옵션을 왼쪽에서 고정 조정하고, 메인 영역에서 큐를 검수합니다.
            </p>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <div ref={sidebarScrollRef} className="sidebar-scroll h-full overflow-y-auto pr-2">
          <div className="space-y-4 pb-6">
            <SidebarSection className="bg-[linear-gradient(180deg,rgba(36,54,80,0.62),rgba(15,23,42,0.78))] p-4">
              <div className="mb-2.5">
                <SectionEyebrow>Audio Pipeline</SectionEyebrow>
                <h2 className="text-sm font-semibold text-white">오디오</h2>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  추출은 항상 수행되고, 처리 방식만 선택합니다.
                </p>
              </div>
              <SidebarSelect label="오디오 처리" value={audioMode} options={audioOptions} onChange={onAudioModeChange} />
            </SidebarSection>

            <SidebarSection className="bg-[linear-gradient(180deg,rgba(27,64,104,0.46),rgba(15,23,42,0.82))] p-4">
              <div className="mb-2.5">
                <SectionEyebrow>Upscale Core</SectionEyebrow>
                <h2 className="text-sm font-semibold text-white">업스케일링</h2>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  핵심 단계이며 목표 해상도로 작업합니다.
                </p>
              </div>
              <SidebarSelect
                label="목표값"
                value={upscaleTarget}
                options={upscaleTargets}
                helper="기본은 해상도값"
                onChange={onUpscaleTargetChange}
              />
            </SidebarSection>

            <SidebarSection className="bg-[linear-gradient(180deg,rgba(44,44,92,0.38),rgba(15,23,42,0.8))] p-4">
              <div className="mb-2.5 flex items-start justify-between gap-4">
                <div>
                  <SectionEyebrow>Optional Motion</SectionEyebrow>
                  <h2 className="text-sm font-semibold text-white">프레임 보간</h2>
                  <p className="mt-1 text-xs leading-5 text-slate-400">
                    부가 기능으로 사용 여부를 고릅니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onFrameInterpolationToggle}
                  className={`inline-flex h-8 min-w-[78px] items-center justify-center rounded-full px-3 text-xs font-semibold transition ${
                    frameInterpolationEnabled
                      ? "bg-sky-400/20 text-sky-100 ring-1 ring-inset ring-sky-300/30"
                      : "bg-white/5 text-slate-300 ring-1 ring-inset ring-white/10"
                  }`}
                >
                  {frameInterpolationEnabled ? "사용 중" : "사용 안 함"}
                </button>
              </div>
              <label className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-slate-100">목표 FPS</span>
                  <span className="text-[11px] text-slate-400">30~60 직접 입력</span>
                </div>
                <input
                  type="number"
                  min={30}
                  max={60}
                  step={1}
                  value={frameTarget}
                  disabled={!frameInterpolationEnabled}
                  onChange={(event) => onFrameTargetChange(event.target.value)}
                  className="rounded-[18px] border border-white/10 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-100 outline-none transition focus:border-sky-400/60 disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>
            </SidebarSection>

            <SidebarSection className="bg-[linear-gradient(180deg,rgba(24,90,88,0.34),rgba(16,58,74,0.24),rgba(15,23,42,0.82))] p-4">
              <div className="mb-2.5">
                <SectionEyebrow>Parallel Split</SectionEyebrow>
                <h2 className="text-sm font-semibold text-white">병렬 복수 처리</h2>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  기본은 통짜 처리이며, 이후 분할 병렬 처리 실험을 위한 설정 축입니다.
                </p>
              </div>
              <div className="space-y-3">
                <SidebarSelect
                  label="처리 방식"
                  value={parallelProcessMode}
                  options={parallelProcessModes}
                  onChange={(value) => onParallelProcessModeChange(value as (typeof parallelProcessModes)[number])}
                />
                <SidebarSelect
                  label="병렬 구간"
                  value={parallelSegmentCount}
                  options={parallelSegmentOptions}
                  disabled={parallelProcessMode !== "병렬 복수 처리"}
                  helper="병렬 처리 사용 시 선택"
                  onChange={(value) => onParallelSegmentCountChange(value as (typeof parallelSegmentOptions)[number])}
                />
              </div>
            </SidebarSection>

            <SidebarSection className="bg-[linear-gradient(180deg,rgba(88,43,106,0.32),rgba(41,22,73,0.24),rgba(15,23,42,0.8))] p-4">
              <div className="mb-2.5">
                <SectionEyebrow>Encode Output</SectionEyebrow>
                <h2 className="text-sm font-semibold text-white">출력 형식</h2>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  확장자와 코덱을 분리해서 제어합니다.
                </p>
              </div>
              <div className="space-y-3">
                <SidebarSelect label="확장자" value={extension} options={outputExtensions} onChange={onExtensionChange} />
                <SidebarSelect label="코덱" value={codec} options={codecOptions} onChange={onCodecChange} />
              </div>
            </SidebarSection>

            <SidebarSection className="bg-[linear-gradient(180deg,rgba(124,35,54,0.3),rgba(86,20,39,0.22),rgba(15,23,42,0.82))] p-4">
              <div className="mb-2.5">
                <SectionEyebrow>Review Cadence</SectionEyebrow>
                <h2 className="text-sm font-semibold text-white">프리뷰 비교</h2>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  몇 초 간격으로 리뷰 이미지를 생성할지 정합니다.
                </p>
              </div>
              <label className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-slate-100">비교 간격</span>
                  <span className="text-[11px] text-slate-400">1~60초 직접 입력</span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  value={previewInterval}
                  onChange={(event) => onPreviewIntervalChange(event.target.value)}
                  className="rounded-[18px] border border-white/10 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-100 outline-none transition focus:border-sky-400/60"
                />
              </label>
            </SidebarSection>
          </div>
        </div>
      </div>

      <div className="mt-4 flex-none space-y-4 border-t border-white/[0.08] pt-4">
        <div className="rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(34,197,246,0.18),rgba(8,47,73,0.46))] p-4 shadow-[0_16px_40px_rgba(14,165,233,0.12)]">
          <div className="text-xs uppercase tracking-[0.18em] text-sky-200">Ready To Start</div>
          <div className="mt-2 text-sm leading-6 text-slate-300">
            {isQueueActive
              ? "현재 실행 중인 작업을 이 자리에서 바로 취소할 수 있습니다. 취소 시 진행 중이던 큐는 중단되고 남은 항목은 대기 상태로 되돌아갑니다."
              : `선택 파일 ${selectedFileCount}개가 큐에 포함됩니다. 현재 방식은 ${parallelProcessMode}${parallelProcessMode === "병렬 복수 처리" ? ` · ${parallelSegmentCount}` : ""} 기준으로 준비되며, 시작 시 오디오 추출, AI 업스케일, 최종 인코드/병합 순서로 진행합니다.`}
          </div>
          <button
            type="button"
            onClick={isQueueActive ? onCancelQueue : onStartQueue}
            disabled={!isQueueActive && !canStartQueue}
            className={`mt-4 w-full rounded-2xl px-4 py-3 text-sm font-semibold transition ${
              isQueueActive
                ? "bg-[linear-gradient(180deg,rgba(244,63,94,0.95),rgba(157,23,77,0.92))] text-rose-50 shadow-[0_14px_30px_rgba(244,63,94,0.24)] hover:brightness-110"
                : "bg-[linear-gradient(180deg,#5ad2ff,#38bdf8)] text-slate-950 shadow-[0_14px_30px_rgba(56,189,248,0.22)] hover:brightness-110"
            } disabled:cursor-not-allowed disabled:opacity-55`}
          >
            {isQueueActive ? "작업 취소" : "작업 시작"}
          </button>
        </div>
      </div>
    </aside>
  );
}
