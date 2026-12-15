import { AlertCircle, CheckCircle2, Info, Loader2, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 role="status" aria-label="Loading" className={cn("size-6 animate-spin text-hint-light", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("skeleton block rounded-md", className)} />;
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-separator px-6 py-12 text-center">
      {icon && <div className="mb-1 text-hint-light [&_svg]:size-9">{icon}</div>}
      <p className="text-[15px] font-semibold text-text">{title}</p>
      {body && <p className="max-w-sm text-sm text-hint">{body}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

const alertTones = {
  info: { box: "border-info-border bg-info-soft text-info", icon: Info },
  success: { box: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: CheckCircle2 },
  warning: { box: "border-warning-border bg-warning-soft text-warning", icon: TriangleAlert },
  danger: { box: "border-danger-border bg-danger-soft text-danger", icon: AlertCircle },
} as const;

export function Alert({ tone = "info", title, children }: { tone?: keyof typeof alertTones; title?: string; children?: ReactNode }) {
  const { box, icon: Icon } = alertTones[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-3 rounded-xl border px-4 py-3 text-sm", box)}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div>}
      </div>
    </div>
  );
}
