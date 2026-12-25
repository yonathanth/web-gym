"use client";

import { useQuery } from "@tanstack/react-query";
import type { CompanySummary } from "@gym/shared";
import { Building2 } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/field";
import { api } from "@/lib/api";

export function CompanyPicker({ onPick }: { onPick: (c: CompanySummary) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const q = useDeferredValue(query.trim());
  const results = useQuery({ queryKey: ["companies", "search", q], queryFn: () => api<CompanySummary[]>(`/companies?search=${encodeURIComponent(q)}`), enabled: open });
  const matches = (results.data ?? []).slice(0, 8);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={box} className="relative">
      <Building2 className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
      <Input value={query} onChange={(e) => setQuery(e.target.value)} onFocus={() => setOpen(true)} placeholder="Company name or TIN" className="pl-10" role="combobox" aria-expanded={open} aria-label="Company" />
      {open && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-separator bg-surface p-1 shadow-pop">
          {results.isLoading ? (
            <li className="px-3 py-2 text-sm text-hint">Searching…</li>
          ) : !matches.length ? (
            <li className="px-3 py-2 text-sm text-hint">No companies found. Add them under Companies.</li>
          ) : (
            matches.map((c) => (
              <li
                key={c.id}
                role="option"
                aria-selected={false}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onPick(c);
                }}
                className="flex cursor-pointer justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-neutral-50"
              >
                <span className="truncate font-medium">{c.name}</span>
                <span className="font-mono text-hint">{c.tin}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
