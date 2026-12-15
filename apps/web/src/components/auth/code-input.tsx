"use client";

import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Input } from "../ui/field";

export function CodeInput({ value, onChange, className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: string; onChange: (v: string) => void }) {
  return (
    <Input
      {...props}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="123456"
      maxLength={6}
      className={cn("h-12 text-center font-mono text-xl tracking-[0.4em]", className)}
    />
  );
}
