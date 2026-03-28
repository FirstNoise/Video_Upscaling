type SectionEyebrowProps = {
  children: string;
};

export function SectionEyebrow({ children }: SectionEyebrowProps) {
  return <div className="text-[10px] font-medium uppercase tracking-[0.32em] text-slate-400">{children}</div>;
}
