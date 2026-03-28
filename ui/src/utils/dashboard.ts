import type { FileItem } from "../data/dashboard";

export function processStatusTone(status: FileItem["processStatus"]) {
  switch (status) {
    case "done":
      return "bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-400/20";
    case "processing":
      return "bg-sky-500/15 text-sky-100 ring-1 ring-inset ring-sky-400/20";
    case "paused":
      return "bg-amber-500/15 text-amber-100 ring-1 ring-inset ring-amber-400/20";
    case "failed":
      return "bg-rose-500/15 text-rose-100 ring-1 ring-inset ring-rose-400/20";
    case "queued":
      return "bg-indigo-500/15 text-indigo-100 ring-1 ring-inset ring-indigo-400/20";
    default:
      return "bg-slate-100/5 text-slate-300 ring-1 ring-inset ring-white/10";
  }
}

export function processStatusLabel(status: FileItem["processStatus"]) {
  switch (status) {
    case "processing":
      return "작업 중";
    case "queued":
      return "대기 중";
    case "paused":
      return "일시정지";
    case "done":
      return "완료";
    case "failed":
      return "실패";
    default:
      return "준비됨";
  }
}
