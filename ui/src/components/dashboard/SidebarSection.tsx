import type { ReactNode } from "react";

type SidebarSectionProps = {
  className: string;
  children: ReactNode;
};

export function SidebarSection({ className, children }: SidebarSectionProps) {
  return (
    <section
      className={`rounded-[24px] border border-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.025)] ${className}`}
    >
      {children}
    </section>
  );
}
