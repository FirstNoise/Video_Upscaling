import type { BadgeTone } from "./StatusBadge";
import { StatusBadge } from "./StatusBadge";

type MetricCardProps = {
  label: string;
  value: string;
  tone?: string;
  accent?: "sky" | "emerald" | "slate";
  badge?: { label: string; tone?: BadgeTone };
  active?: boolean;
};

export function MetricCard({
  label,
  value,
  tone,
  accent,
  badge,
  active = false,
}: MetricCardProps) {
  const accentStyles =
    accent === "emerald"
      ? "before:bg-emerald-300"
      : accent === "slate"
      ? "before:bg-white/40"
      : "before:bg-sky-300";

  const activeStyles = active
    ? "bg-[linear-gradient(180deg,rgba(24,114,173,0.36),rgba(15,50,79,0.42))] shadow-[0_18px_40px_rgba(14,165,233,0.12)]"
    : "bg-[linear-gradient(180deg,rgba(30,41,59,0.72),rgba(15,23,42,0.88))] shadow-[0_16px_34px_rgba(0,0,0,0.18)]";

  return (
    <div
      className={`relative overflow-hidden rounded-[22px] border border-white/[0.08] px-4 py-3 before:absolute before:left-4 before:top-3.5 before:h-1.5 before:w-8 before:rounded-full after:absolute after:right-0 after:top-0 after:h-16 after:w-16 after:rounded-full after:bg-white/[0.025] after:blur-2xl ${accentStyles} ${activeStyles}`}
    >
      <div className="pl-0">
        <div className="flex items-start justify-between gap-3 pt-3">
          <div className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">{label}</div>
          {badge ? <StatusBadge label={badge.label} tone={badge.tone ?? "slate"} /> : null}
        </div>
        <div className={`mt-2 text-[1.02rem] font-semibold leading-tight ${tone ?? "text-slate-50"}`}>{value}</div>
      </div>
    </div>
  );
}
