type SidebarSelectProps = {
  label: string;
  value: string;
  options: readonly string[];
  disabled?: boolean;
  helper?: string;
  onChange: (value: string) => void;
};

export function SidebarSelect({
  label,
  value,
  options,
  disabled = false,
  helper,
  onChange,
}: SidebarSelectProps) {
  return (
    <label className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-slate-100">{label}</span>
        {helper ? <span className="text-[11px] text-slate-400">{helper}</span> : null}
      </div>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-[18px] border border-white/10 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-100 outline-none transition focus:border-sky-400/60 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}
