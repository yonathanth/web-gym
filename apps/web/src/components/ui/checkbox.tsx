"use client";

import { Check, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  disabled,
  label,
  description,
  aside,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
}) {
  const on = checked || indeterminate;
  return (
    <label className={cn("flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors", disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer hover:bg-neutral-50")}>
      <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden
        className={cn(
          "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-1",
          on ? "border-ink bg-ink text-white" : "border-neutral-300 bg-surface",
        )}
      >
        {indeterminate ? <Minus className="size-3.5" strokeWidth={3} /> : checked && <Check className="size-3.5" strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-text">
          {label}
          {aside}
        </span>
        {description && <span className="mt-0.5 block text-[13px] text-hint">{description}</span>}
      </span>
    </label>
  );
}
