import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-separator bg-surface p-5 shadow-card", className)}>{children}</div>;
}

export function CardHeader({ title, description, aside }: { title: ReactNode; description?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-text">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-hint">{description}</p>}
      </div>
      {aside}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="text-sm text-hint">{eyebrow}</p>}
        <h1 className="text-[26px] leading-tight font-bold tracking-tight text-text">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-hint">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

const ICON_TONES = {
  brand: "text-brand-ink",
  neutral: "text-neutral-500",
  sky: "text-sky-600",
  violet: "text-violet-600",
  amber: "text-amber-600",
  danger: "text-danger",
} as const;

export function IconTile({ children, tone = "brand", size = "md" }: { children: ReactNode; tone?: keyof typeof ICON_TONES; size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center border border-separator bg-neutral-50",
        size === "sm" ? "size-9 rounded-lg [&_svg]:size-4" : "size-10 rounded-xl [&_svg]:size-[18px]",
        ICON_TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export function StatCard({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <Card className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm text-hint">{label}</p>
        <p className="tabular mt-1 text-2xl font-bold tracking-tight text-text">{value}</p>
        {hint && <p className="mt-1 text-[13px] text-hint">{hint}</p>}
      </div>
      {icon && <IconTile>{icon}</IconTile>}
    </Card>
  );
}
