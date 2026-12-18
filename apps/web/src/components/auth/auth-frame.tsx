import type { ReactNode } from "react";
import { LogoTile } from "@/components/brand/logo-mark";

export function AuthFrame({ businessName, title, subtitle, children, wide }: { businessName: string; title: string; subtitle?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <main className="bg-grid-pattern flex min-h-dvh items-center justify-center px-4 py-10">
      <div className={wide ? "w-full max-w-xl" : "w-full max-w-md"}>
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <LogoTile className="size-10" />
          <span className="text-lg font-bold tracking-tight">{businessName}</span>
        </div>
        <div className="animate-fade-up rounded-3xl border border-separator bg-surface p-6 shadow-pop sm:p-8">
          <h1 className="text-[24px] leading-tight font-bold tracking-tight">{title}</h1>
          {subtitle && <div className="mt-1.5 text-[15px] text-hint">{subtitle}</div>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </main>
  );
}
