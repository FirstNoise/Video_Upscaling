import { assetUrl } from "../../lib/assetUrl";

type PreviewPanelsProps = {
  previewInterval: string;
  upscaleTarget: string;
  extension: string;
  codec: string;
  beforePreviewPath: string | null;
  afterPreviewPath: string | null;
  beforePreviewVersion: string | number | null;
  afterPreviewVersion: string | number | null;
  sampleTimeSeconds: number | null;
  currentAdapterLabel: string;
  currentStageLabel: string;
};

export function PreviewPanels({
  previewInterval,
  upscaleTarget,
  extension,
  codec,
  beforePreviewPath,
  afterPreviewPath,
  beforePreviewVersion,
  afterPreviewVersion,
  sampleTimeSeconds,
  currentAdapterLabel,
  currentStageLabel,
}: PreviewPanelsProps) {
  const sampleLabel =
    sampleTimeSeconds != null && sampleTimeSeconds > 0
      ? `${sampleTimeSeconds.toLocaleString()}초 지점 비교`
      : `${previewInterval}초 간격 비교`;

  return (
    <section className="grid grid-cols-2 gap-5">
      <div className="overflow-hidden rounded-[30px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(22,32,54,0.84),rgba(11,19,34,0.95))] p-6 shadow-[0_28px_64px_rgba(0,0,0,0.22)] backdrop-blur-xl">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[11px] uppercase tracking-[0.3em] text-slate-400">Preview</div>
            <h3 className="mt-2 text-2xl font-semibold text-white">Before</h3>
          </div>
          <span className="rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-slate-300 ring-1 ring-inset ring-white/10">
            {sampleLabel}
          </span>
        </div>
        <div className="mt-3 text-xs text-slate-400">현재 단계: {currentStageLabel}</div>
        <div className="mt-5 flex aspect-[16/9] w-full items-center justify-center rounded-[24px] border border-dashed border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.035),rgba(255,255,255,0.015))] p-5">
          {beforePreviewPath ? (
            <img
              src={assetUrl(beforePreviewPath, beforePreviewVersion)}
              alt="Before preview"
              className="h-full w-full rounded-[20px] object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center rounded-[20px] bg-[linear-gradient(135deg,rgba(15,23,42,0.78),rgba(15,23,42,0.35))]">
              <div className="text-center">
                <div className="text-lg font-semibold text-slate-200">원본 프리뷰 영역</div>
                <div className="mt-2 text-sm text-slate-400">선택한 간격의 원본 프레임이 이 영역에 노출됩니다.</div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-[30px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(17,36,61,0.88),rgba(10,18,32,0.95))] p-6 shadow-[0_28px_64px_rgba(0,0,0,0.24)] backdrop-blur-xl">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[11px] uppercase tracking-[0.3em] text-slate-400">Preview</div>
            <h3 className="mt-2 text-2xl font-semibold text-white">After</h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-sky-400/15 px-3 py-1 text-xs font-medium text-sky-100 ring-1 ring-inset ring-white/[0.08]">
              {upscaleTarget} / {extension}
            </span>
            <span className="rounded-full bg-sky-400/15 px-2.5 py-1 text-xs font-medium text-sky-50 ring-1 ring-inset ring-white/[0.08]">
              {codec} Ready
            </span>
          </div>
        </div>
        <div className="mt-3 text-xs text-slate-300">결과 생성 경로: {currentAdapterLabel}</div>
        <div className="mt-5 flex aspect-[16/9] w-full items-center justify-center rounded-[24px] border border-dashed border-white/[0.08] bg-[linear-gradient(180deg,rgba(14,165,233,0.09),rgba(255,255,255,0.015))] p-5">
          {afterPreviewPath ? (
            <img
              src={assetUrl(afterPreviewPath, afterPreviewVersion)}
              alt="After preview"
              className="h-full w-full rounded-[20px] object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center rounded-[20px] bg-[linear-gradient(135deg,rgba(14,165,233,0.12),rgba(37,99,235,0.08),rgba(15,23,42,0.45))]">
              <div className="text-center">
                <div className="text-lg font-semibold text-sky-50">결과 프리뷰 영역</div>
                <div className="mt-2 text-sm text-slate-300">
                  같은 타임코드의 처리 결과 프레임이 이 영역에 노출됩니다.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
