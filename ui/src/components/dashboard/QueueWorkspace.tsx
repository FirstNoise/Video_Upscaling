import type { FileItem } from "../../data/dashboard";
import { usePersistentScroll } from "../../hooks/usePersistentScroll";
import { processStatusLabel, processStatusTone } from "../../utils/dashboard";
import { MetricCard } from "./MetricCard";

type QueueSortField = "name" | "modifiedAt" | "duration";
type QueueSortDirection = "asc" | "desc";

type QueueWorkspaceProps = {
  selectedFolder: string;
  scanError: string | null;
  selectedFilesCount: number;
  upscaleTarget: string;
  extension: string;
  codec: string;
  frameInterpolationEnabled: boolean;
  frameTarget: string;
  parallelProcessMode: string;
  parallelSegmentCount: string;
  stageDetails: Array<{
    label: string;
    status: string;
    routeLabel: string;
    usesRecovery: boolean;
    previewPath: string | null;
  }>;
  currentAdapterLabel: string;
  currentPipelineHint: string;
  visibleQueueFiles: FileItem[];
  selectedIds: string[];
  allSelected: boolean;
  fileSearchQuery: string;
  sortField: QueueSortField;
  sortDirection: QueueSortDirection;
  onSearchQueryChange: (value: string) => void;
  onSortFieldChange: (value: QueueSortField) => void;
  onSortDirectionChange: (value: QueueSortDirection) => void;
  onToggleSelectAll: () => void;
  onPickFolder: () => void | Promise<void>;
  onRefreshFileList: () => void | Promise<void>;
  onToggleSelection: (id: string) => void;
};

function formatModifiedAt(value?: string) {
  if (!value) {
    return "수정일 없음";
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return "수정일 없음";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

export function QueueWorkspace({
  selectedFolder,
  scanError,
  selectedFilesCount,
  upscaleTarget,
  extension,
  codec,
  frameInterpolationEnabled,
  frameTarget,
  parallelProcessMode,
  parallelSegmentCount,
  stageDetails,
  currentAdapterLabel,
  currentPipelineHint,
  visibleQueueFiles,
  selectedIds,
  allSelected,
  fileSearchQuery,
  sortField,
  sortDirection,
  onSearchQueryChange,
  onSortFieldChange,
  onSortDirectionChange,
  onToggleSelectAll,
  onPickFolder,
  onRefreshFileList,
  onToggleSelection,
}: QueueWorkspaceProps) {
  const listScrollRef = usePersistentScroll<HTMLDivElement>("queue-file-list");
  const hasSelectedFolder = selectedFolder !== "아직 선택된 작업 폴더가 없습니다.";

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-[30px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(22,32,54,0.86),rgba(11,19,34,0.96))] p-6 shadow-[0_30px_70px_rgba(0,0,0,0.24)] backdrop-blur-xl">
      <div className="absolute right-[-10%] top-[-6%] h-40 w-40 rounded-full bg-sky-400/10 blur-3xl" />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.3em] text-slate-400">Main Workspace</div>
          <h2 className="mt-2 text-3xl font-semibold text-white">파일 선택 및 큐 구성</h2>
          <p className="mt-2 text-sm leading-6 text-slate-300/80">
            폴더를 탐색하고, 메인에서 처리할 파일을 선별합니다.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onToggleSelectAll}
            className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.04))] px-4 py-3 text-sm font-medium text-slate-100 transition hover:bg-white/10"
          >
            {allSelected ? "전체 해제" : "전체 선택"}
          </button>
          <button
            type="button"
            onClick={onPickFolder}
            className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.04))] px-4 py-3 text-sm font-medium text-slate-100 transition hover:bg-white/10"
          >
            폴더 탐색
          </button>
          <button
            type="button"
            onClick={() => window.electronAPI.openSettingsWindow()}
            className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,rgba(56,189,248,0.18),rgba(37,99,235,0.18))] px-4 py-3 text-sm font-medium text-sky-100 shadow-[0_12px_24px_rgba(37,99,235,0.12)] transition hover:brightness-110"
          >
            설정 열기
          </button>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <div className="flex-1 rounded-[22px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.03))] px-4 py-3 text-sm text-slate-300">
          현재 작업 폴더: <span className="text-slate-100">{selectedFolder}</span>
        </div>
        <button
          type="button"
          onClick={onRefreshFileList}
          disabled={!hasSelectedFolder}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.04))] text-lg font-semibold text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
          title="현재 작업 폴더 파일 리스트 새로고침"
          aria-label="파일 리스트 새로고침"
        >
          ↻
        </button>
      </div>
      {scanError ? (
        <div className="mt-3 rounded-[20px] border border-rose-300/15 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          폴더 스캔 중 문제가 발생했습니다: {scanError}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-white/10 bg-black/10 px-3 py-1 text-xs font-medium text-slate-200">
          현재 상태: 자동 처리
        </span>
      </div>
      <div className="mt-3 rounded-[18px] border border-white/[0.08] bg-black/10 px-4 py-3 text-sm text-slate-300">
        {currentPipelineHint}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-[0.9fr_1fr_0.95fr_0.95fr_1fr] 2xl:gap-4">
        <MetricCard label="선택 파일" value={`${selectedFilesCount}개`} accent="slate" />
        <MetricCard label="목표 출력" value={upscaleTarget} accent="slate" />
        <MetricCard label="출력 형식" value={`${extension} / ${codec}`} accent="slate" />
        <MetricCard
          label="프레임 보간"
          value={frameInterpolationEnabled ? `${frameTarget}fps` : "비활성"}
          tone={frameInterpolationEnabled ? "text-sky-200" : "text-slate-300"}
          accent={frameInterpolationEnabled ? "sky" : "slate"}
          active={frameInterpolationEnabled}
          badge={
            frameInterpolationEnabled
              ? { label: "사용 중", tone: "sky" }
              : { label: "비활성", tone: "slate" }
          }
        />
        <MetricCard
          label="병렬 복수 처리"
          value={parallelProcessMode === "병렬 복수 처리" ? parallelSegmentCount : "비활성"}
          tone={parallelProcessMode === "병렬 복수 처리" ? "text-emerald-200" : "text-slate-300"}
          accent={parallelProcessMode === "병렬 복수 처리" ? "emerald" : "slate"}
          active={parallelProcessMode === "병렬 복수 처리"}
          badge={
            parallelProcessMode === "병렬 복수 처리"
              ? { label: "사용 중", tone: "emerald" }
              : { label: "통짜", tone: "slate" }
          }
        />
      </div>

      <div className="mt-6 grid gap-3 xl:grid-cols-[minmax(0,1fr)_210px_150px]">
        <label className="flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-400">파일 검색</span>
          <input
            type="search"
            value={fileSearchQuery}
            onChange={(event) => onSearchQueryChange(event.target.value)}
            disabled={!hasSelectedFolder}
            placeholder={hasSelectedFolder ? "파일명을 입력해 검색" : "작업 폴더를 먼저 선택하세요"}
            className="rounded-[18px] border border-white/[0.08] bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-sky-400/60 disabled:cursor-not-allowed disabled:opacity-50"
          />
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-400">정렬 기준</span>
          <select
            value={sortField}
            onChange={(event) => onSortFieldChange(event.target.value as QueueSortField)}
            className="rounded-[18px] border border-white/[0.08] bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-sky-400/60"
          >
            <option value="name">이름</option>
            <option value="modifiedAt">마지막 수정 날짜</option>
            <option value="duration">길이</option>
          </select>
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-400">정렬 방향</span>
          <select
            value={sortDirection}
            onChange={(event) => onSortDirectionChange(event.target.value as QueueSortDirection)}
            className="rounded-[18px] border border-white/[0.08] bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-sky-400/60"
          >
            <option value="asc">오름차순</option>
            <option value="desc">내림차순</option>
          </select>
        </label>
      </div>

      <div className="mt-6 overflow-hidden rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.025),rgba(255,255,255,0.015))]">
        <div className="grid grid-cols-[72px_minmax(0,1fr)_132px_96px_96px_96px] bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.025))] px-5 py-4 text-xs uppercase tracking-[0.18em] text-slate-400 xl:grid-cols-[72px_minmax(0,1fr)_152px_110px_110px_110px]">
          <div>선택</div>
          <div>파일명</div>
          <div>수정일</div>
          <div>길이</div>
          <div>해상도</div>
          <div>상태</div>
        </div>
        <div
          ref={listScrollRef}
          className="min-h-[18rem] max-h-[min(42rem,calc(100vh-28rem))] overflow-y-auto"
        >
          <div className="divide-y divide-white/[0.08]">
            {visibleQueueFiles.map((file) => {
              const checked = selectedIds.includes(file.id);

              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onToggleSelection(file.id)}
                  className="grid w-full grid-cols-[72px_minmax(0,1fr)_132px_96px_96px_96px] items-center px-5 py-4 text-left transition hover:bg-[linear-gradient(90deg,rgba(56,189,248,0.06),rgba(255,255,255,0.01))] xl:grid-cols-[72px_minmax(0,1fr)_152px_110px_110px_110px]"
                >
                  <div>
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-xs ${
                        checked
                          ? "border-sky-300/40 bg-sky-400/15 text-sky-100"
                          : "border-white/10 bg-white/5 text-slate-500"
                      }`}
                    >
                      {checked ? "✓" : ""}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-100">{file.name}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {file.processStatus === "processing"
                        ? "자동 처리 파이프라인 기준으로 실제 작업 중"
                        : checked
                        ? "선택된 작업 대상 파일"
                        : "작업 폴더에서 탐색된 영상 파일"}
                    </div>
                  </div>
                  <div className="text-sm text-slate-300">{formatModifiedAt(file.modifiedAt)}</div>
                  <div className="text-sm text-slate-300">{file.duration ?? "분석 대기"}</div>
                  <div className="text-sm text-slate-300">{file.resolution ?? "분석 대기"}</div>
                  <div>
                    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${processStatusTone(file.processStatus)}`}>
                      {processStatusLabel(file.processStatus)}
                    </span>
                  </div>
                </button>
              );
            })}
            {!visibleQueueFiles.length ? (
              <div className="px-5 py-8 text-center text-sm text-slate-400">
                {hasSelectedFolder
                  ? "검색 결과가 없습니다. 다른 파일명이나 정렬 기준을 확인해주세요."
                  : "폴더를 선택하면 이 영역에서 파일을 검색하고 정렬할 수 있습니다."}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
