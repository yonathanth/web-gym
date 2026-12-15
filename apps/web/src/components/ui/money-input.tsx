"use client";

import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Input } from "./field";

export function MoneyInput({ value, onChange, className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-medium text-hint">ETB</span>
      <Input
        {...props}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))}
        className={cn("tabular pl-12", className)}
        placeholder={props.placeholder ?? "0.00"}
      />
    </div>
  );
}
