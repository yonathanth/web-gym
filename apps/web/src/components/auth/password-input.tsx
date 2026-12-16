"use client";

import { Check, Eye, EyeOff, X } from "lucide-react";
import { passwordProblems, type PasswordContext } from "@gym/shared";
import { useState, type InputHTMLAttributes } from "react";
import { usePasswordMinLength } from "@/lib/app-settings";
import { cn } from "@/lib/cn";
import { Input } from "../ui/field";

export function PasswordInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? "text" : "password"} className={cn("pr-11", className)} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-hint hover:bg-pill hover:text-text"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function PasswordChecklist({ password, context }: { password: string; context?: PasswordContext }) {
  const min = usePasswordMinLength();
  const problems = passwordProblems(password, context, min);
  const rules = [
    { label: `At least ${min} characters`, ok: password.length >= min },
    { label: "Three of: lowercase, uppercase, numbers, symbols", ok: !problems.some((p) => p.startsWith("Mix")) && password.length > 0 },
    { label: "Not common, repetitive or personal", ok: password.length > 0 && !problems.some((p) => /common|repeating|name/.test(p)) },
  ];
  return (
    <ul className="flex flex-col gap-1 text-[13px]">
      {rules.map((r) => (
        <li key={r.label} className={cn("flex items-center gap-1.5", r.ok ? "text-brand-ink" : "text-hint")}>
          {r.ok ? <Check className="size-3.5" strokeWidth={2.5} /> : <X className="size-3.5" />}
          {r.label}
        </li>
      ))}
    </ul>
  );
}
