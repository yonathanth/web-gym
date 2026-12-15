"use client";

import { ChevronDown, KeyRound, LogOut } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { initials } from "@/lib/format";
import { useMe, useSignOut } from "@/lib/session";

export function UserMenu() {
  const me = useMe();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2.5 rounded-xl py-1 pr-2 pl-1 transition-colors hover:bg-pill"
      >
        <span className="grid size-8 place-items-center rounded-full bg-ink text-xs font-semibold text-white">{initials(me.fullName)}</span>
        <span className="hidden text-left sm:block">
          <span className="block max-w-40 truncate text-sm leading-tight font-semibold">{me.fullName}</span>
          <span className="block max-w-40 truncate text-xs leading-tight text-hint">{me.roles.map((r) => r.name).join(", ")}</span>
        </span>
        <ChevronDown className="size-4 text-hint" />
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-40 mt-2 w-64 animate-[pop-in_0.15s_ease-out] rounded-2xl border border-separator bg-surface p-1.5 shadow-pop">
          <div className="px-3 py-2.5">
            <p className="truncate text-sm font-semibold">{me.fullName}</p>
            <p className="truncate text-[13px] text-hint">{me.email}</p>
          </div>
          <div className="my-1 h-px bg-separator" />
          <Link role="menuitem" href="/account" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm hover:bg-pill">
            <KeyRound className="size-4 text-hint" /> Account & security
          </Link>
          <button role="menuitem" type="button" onClick={signOut} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-danger hover:bg-danger-soft">
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
