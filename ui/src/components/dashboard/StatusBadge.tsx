export type BadgeTone = "sky" | "emerald" | "slate" | "amber" | "rose";

type StatusBadgeProps = {
  label: string;
  tone?: BadgeTone;
};

export function StatusBadge({ label, tone = "sky" }: StatusBadgeProps) {
  const styles =
    tone === "emerald"
      ? "border-emerald-300/25 bg-[linear-gradient(180deg,rgba(74,222,128,0.18),rgba(16,185,129,0.12))] text-emerald-50 shadow-[0_6px_20px_rgba(16,185,129,0.16)]"
      : tone === "amber"
      ? "border-amber-300/25 bg-[linear-gradient(180deg,rgba(251,191,36,0.18),rgba(217,119,6,0.14))] text-amber-50 shadow-[0_6px_20px_rgba(245,158,11,0.16)]"
      : tone === "rose"
      ? "border-rose-300/25 bg-[linear-gradient(180deg,rgba(251,113,133,0.18),rgba(225,29,72,0.14))] text-rose-50 shadow-[0_6px_20px_rgba(244,63,94,0.16)]"
      : tone === "slate"
      ? "border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(148,163,184,0.08))] text-slate-100"
      : "border-sky-300/25 bg-[linear-gradient(180deg,rgba(56,189,248,0.18),rgba(59,130,246,0.14))] text-sky-50 shadow-[0_6px_20px_rgba(56,189,248,0.18)]";

  return (
    <span
      className={`inline-flex min-w-[78px] items-center justify-center whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.08em] ${styles}`}
    >
      {label}
    </span>
  );
}
