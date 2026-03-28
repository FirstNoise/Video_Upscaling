import { useEffect, useState } from "react";

const residentModelOptions = [
  { value: 0, label: "0개", description: "현재처럼 작업 시작 시점에만 모델을 로드합니다." },
  { value: 1, label: "1개", description: "같은 업스케일 모델 1개를 미리 준비합니다." },
  { value: 2, label: "2개", description: "병렬 2구간 실험을 바로 시작할 수 있게 준비합니다." },
  { value: 3, label: "3개", description: "중간 화질 구간의 병렬 처리 실험을 위한 준비값입니다." },
  { value: 4, label: "4개", description: "고화질 혼합 큐 전 실험용으로 여유 있게 준비합니다." },
  { value: 5, label: "5개", description: "현재 흐름 기준 최대 병렬 구간 후보까지 상주시킵니다." },
] as const;

type SettingsSection = "output" | "resident-model";

const SettingsDialog = () => {
  const [activeSection, setActiveSection] = useState<SettingsSection>("output");
  const [outputDirectory, setOutputDirectory] = useState("");
  const [resolvedOutputDirectory, setResolvedOutputDirectory] = useState("");
  const [usesDefaultOutputDirectory, setUsesDefaultOutputDirectory] = useState(true);
  const [residentModelCount, setResidentModelCount] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;

    const loadSettings = async () => {
      const settings = await window.electronAPI.loadDashboardSettings();

      if (disposed) {
        return;
      }

      setOutputDirectory(settings.outputDirectory ?? "");
      setResolvedOutputDirectory(settings.resolvedOutputDirectory);
      setUsesDefaultOutputDirectory(settings.usesDefaultOutputDirectory);
      setResidentModelCount(settings.residentModelCount ?? 0);
    };

    void loadSettings();

    return () => {
      disposed = true;
    };
  }, []);

  const handlePickOutputDirectory = async () => {
    const folderPath = await window.electronAPI.pickFolder();
    if (folderPath) {
      setOutputDirectory(folderPath);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveNotice(null);

    try {
      const settings = await window.electronAPI.saveDashboardSettings({
        outputDirectory: outputDirectory.trim() ? outputDirectory.trim() : null,
        residentModelCount,
      });
      setOutputDirectory(settings.outputDirectory ?? "");
      setResolvedOutputDirectory(settings.resolvedOutputDirectory);
      setUsesDefaultOutputDirectory(settings.usesDefaultOutputDirectory);
      setResidentModelCount(settings.residentModelCount ?? 0);
      setSaveNotice("설정을 저장했습니다.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center bg-[#0f1726]">
      <div className="flex h-[700px] w-[1120px] overflow-hidden rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,rgba(19,31,53,0.96),rgba(11,19,34,0.98))] shadow-[0_30px_80px_rgba(0,0,0,0.35)]">
        <div className="flex w-[268px] flex-col border-r border-white/10 bg-[linear-gradient(180deg,rgba(17,29,48,0.95),rgba(11,18,31,0.98))] px-7 py-8">
          <div className="text-[11px] uppercase tracking-[0.28em] text-sky-300">Settings</div>
          <h1 className="mt-4 text-[1.8rem] font-semibold text-white">
            {activeSection === "output" ? "저장 경로 설정" : "모델 상주 설정"}
          </h1>
          <p className="mt-4 text-sm leading-6 text-slate-400">
            {activeSection === "output"
              ? "출력 저장 위치만 담당하는 독립 항목입니다. 작업 폴더 선택은 메인 대시보드에서 진행합니다."
              : "동일 업스케일 모델을 몇 개까지 미리 상주시킬지 정하는 독립 항목입니다."}
          </p>

          <div className="mt-8 space-y-3">
            <button
              type="button"
              onClick={() => setActiveSection("output")}
              className={`w-full rounded-[22px] border px-4 py-4 text-left transition ${
                activeSection === "output"
                  ? "border-sky-300/30 bg-[linear-gradient(180deg,rgba(24,114,173,0.34),rgba(15,50,79,0.42))] shadow-[0_16px_34px_rgba(14,165,233,0.14)]"
                  : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
              }`}
            >
              <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">Output Policy</div>
              <div className="mt-2 text-base font-semibold text-white">저장 경로 설정</div>
              <div className="mt-2 text-sm leading-6 text-slate-400">
                완료 파일 저장 위치를 별도로 관리합니다.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection("resident-model")}
              className={`w-full rounded-[22px] border px-4 py-4 text-left transition ${
                activeSection === "resident-model"
                  ? "border-cyan-300/30 bg-[linear-gradient(180deg,rgba(16,116,110,0.28),rgba(10,45,60,0.4))] shadow-[0_16px_34px_rgba(34,211,238,0.12)]"
                  : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
              }`}
            >
              <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">Resident Runtime</div>
              <div className="mt-2 text-base font-semibold text-white">모델 상주 설정</div>
              <div className="mt-2 text-sm leading-6 text-slate-400">
                동일 모델을 0개부터 최대 5개까지 미리 준비합니다.
              </div>
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-white/10 px-8 py-6">
            <div>
              <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">
                {activeSection === "output" ? "Output Policy" : "Resident Runtime"}
              </div>
              <h2 className="mt-2 text-2xl font-semibold text-white">
                {activeSection === "output" ? "출력 저장 위치" : "업스케일 모델 상주 개수"}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => window.close()}
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/10"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-8 py-8">
            {activeSection === "output" ? (
              <>
                <section className="rounded-[24px] border border-white/10 bg-[linear-gradient(180deg,rgba(36,54,80,0.45),rgba(15,23,42,0.72))] p-5">
                  <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">Custom Output</div>
                  <div className="mt-3 text-sm leading-6 text-slate-300">
                    사용자가 저장 경로를 지정하면 처리 완료 파일은 그 위치에 바로 저장됩니다.
                  </div>
                  <div className="mt-4 flex items-center gap-3">
                    <input
                      type="text"
                      value={outputDirectory}
                      onChange={(event) => setOutputDirectory(event.target.value)}
                      placeholder="비워두면 기본 Upscaling-done 폴더를 사용합니다."
                      className="flex-1 rounded-[18px] border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-sky-400/50"
                    />
                    <button
                      type="button"
                      onClick={handlePickOutputDirectory}
                      className="rounded-[18px] border border-white/10 bg-white/5 px-4 py-3 text-sm font-medium text-slate-100 transition hover:bg-white/10"
                    >
                      탐색
                    </button>
                  </div>
                </section>

                <section className="rounded-[24px] border border-white/10 bg-[linear-gradient(180deg,rgba(17,39,65,0.65),rgba(11,19,34,0.78))] p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">Resolved Path</div>
                      <div className="mt-3 text-lg font-semibold text-white">
                        {outputDirectory.trim() ? outputDirectory.trim() : resolvedOutputDirectory}
                      </div>
                      <div className="mt-3 text-sm leading-6 text-slate-300">
                        {usesDefaultOutputDirectory && !outputDirectory.trim()
                          ? "저장 경로를 따로 지정하지 않으면 프로그램 기준 위치에 Upscaling-done 폴더를 사용합니다."
                          : "설정한 경로에 완료 파일을 즉시 저장하는 흐름을 기준으로 사용됩니다."}
                      </div>
                    </div>
                    <span className="inline-flex min-w-[78px] items-center justify-center rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.08em] text-slate-100">
                      {outputDirectory.trim() ? "사용자 지정" : "기본 경로"}
                    </span>
                  </div>
                </section>

                <section className="rounded-[24px] border border-amber-300/15 bg-amber-400/10 p-5 text-sm leading-6 text-amber-50">
                  저장 경로 설정은 출력 위치만 담당하는 별도 옵션입니다. 모델 상주 설정과는 섞지 않고 분리해서 유지합니다.
                </section>
              </>
            ) : (
              <>
                <section className="rounded-[24px] border border-white/10 bg-[linear-gradient(180deg,rgba(24,90,88,0.34),rgba(16,58,74,0.24),rgba(15,23,42,0.82))] p-5">
                  <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">Resident Model Pool</div>
                  <div className="mt-3 text-sm leading-6 text-slate-300">
                    동일 업스케일 모델을 몇 개까지 미리 상주시킬지 정합니다. 0개는 현재처럼 작업 시작 시점에만 모델을 로드하는 비상주 방식입니다.
                  </div>
                  <div className="mt-5 grid grid-cols-3 gap-3">
                    {residentModelOptions.map((option) => {
                      const isActive = residentModelCount === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setResidentModelCount(option.value)}
                          className={`rounded-[20px] border px-4 py-4 text-left transition ${
                            isActive
                              ? "border-cyan-300/30 bg-[linear-gradient(180deg,rgba(34,211,238,0.18),rgba(8,47,73,0.38))] shadow-[0_14px_28px_rgba(34,211,238,0.12)]"
                              : "border-white/10 bg-slate-950/30 hover:bg-white/[0.04]"
                          }`}
                        >
                          <div className="text-lg font-semibold text-white">{option.label}</div>
                          <div className="mt-2 text-xs leading-5 text-slate-400">{option.description}</div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="rounded-[24px] border border-white/10 bg-[linear-gradient(180deg,rgba(17,39,65,0.65),rgba(11,19,34,0.78))] p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">Applied Policy</div>
                      <div className="mt-3 text-lg font-semibold text-white">
                        {residentModelCount === 0
                          ? "비상주 모드"
                          : `동일 모델 ${residentModelCount}개 상주`}
                      </div>
                      <div className="mt-3 text-sm leading-6 text-slate-300">
                        {residentModelCount === 0
                          ? "작업을 시작할 때만 모델을 로드합니다. 현재 기본 흐름과 같은 모드입니다."
                          : `적용 시 동일 업스케일 모델을 최대 ${residentModelCount}개까지 미리 준비하는 방향으로 사용합니다.`}
                      </div>
                    </div>
                    <span className="inline-flex min-w-[92px] items-center justify-center rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.08em] text-slate-100">
                      {residentModelCount === 0 ? "비상주" : `상주 ${residentModelCount}개`}
                    </span>
                  </div>
                </section>

                <section className="rounded-[24px] border border-cyan-300/15 bg-cyan-400/10 p-5 text-sm leading-6 text-cyan-50">
                  모델 상주 설정은 저장 경로와 별개의 옵션입니다. 현재 단계에서는 최대 5개까지 같은 모델을 상주시킬 수 있는 값을 먼저 관리합니다.
                </section>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[linear-gradient(180deg,rgba(15,23,42,0.92),rgba(10,18,32,0.98))] px-8 py-5">
            <div className="text-sm text-slate-400">{saveNotice ?? "적용은 저장만 진행하고 창은 그대로 유지합니다."}</div>
            <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="rounded-[18px] bg-[linear-gradient(180deg,#5ad2ff,#38bdf8)] px-5 py-3 text-sm font-semibold text-slate-950 shadow-[0_14px_30px_rgba(56,189,248,0.22)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? "저장 중..." : "적용"}
            </button>
            <button
              type="button"
              onClick={() => window.close()}
              className="rounded-[18px] border border-white/10 bg-white/5 px-5 py-3 text-sm font-medium text-slate-100 transition hover:bg-white/10"
            >
              취소
            </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsDialog;
