"use client";

import { useQuery } from "@tanstack/react-query";
import { MOVEMENT_TYPES, ADJUSTMENT_REASONS, type MovementEntry, type ProductSummary, type StockStatus } from "@gym/shared";
import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

const STATUS: Record<StockStatus, { label: string; tone: BadgeTone }> = {
  ok: { label: "In stock", tone: "success" },
  low: { label: "Low", tone: "warning" },
  out: { label: "Out", tone: "danger" },
  untracked: { label: "Not tracked", tone: "neutral" },
};

export function StockBadge({ status }: { status: StockStatus }) {
  const { label, tone } = STATUS[status];
  return (
    <Badge tone={tone} dot={status !== "untracked"}>
      {label}
    </Badge>
  );
}

export function movementLabel(m: Pick<MovementEntry, "type" | "reason">): string {
  if (m.type === "adjustment" && m.reason) return ADJUSTMENT_REASONS[m.reason].label;
  return MOVEMENT_TYPES[m.type];
}

export function Quantity({ value, unit }: { value: number; unit?: string }) {
  return (
    <span className={cn("tabular font-medium", value > 0 ? "text-brand-ink" : value < 0 ? "text-danger" : "text-hint")}>
      {value > 0 ? "+" : ""}
      {value}
      {unit && <span className="ml-1 text-xs font-normal text-hint">{unit}</span>}
    </span>
  );
}

export function useActiveProducts() {
  return useQuery({ queryKey: ["catalog", "products", { status: "active" }], queryFn: () => api<ProductSummary[]>("/catalog/products") });
}

export function ProductPicker({ onPick, exclude = [], trackedOnly = true }: { onPick: (p: ProductSummary) => void; exclude?: string[]; trackedOnly?: boolean }) {
  const products = useActiveProducts();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (products.data ?? [])
      .filter((p) => (!trackedOnly || p.trackStock) && !exclude.includes(p.id))
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode?.startsWith(q))
      .slice(0, 8);
  }, [products.data, query, exclude, trackedOnly]);

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (p: ProductSummary) => {
    onPick(p);
    setQuery("");
    setHighlight(0);
  };

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
      <Input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setHighlight(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter" && matches[highlight]) {
            e.preventDefault();
            pick(matches[highlight]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder="Search or scan a product"
        className="pl-10"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {open && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-separator bg-surface p-1 shadow-pop">
          {products.isLoading ? (
            <li className="px-3 py-2 text-sm text-hint">Loading products…</li>
          ) : !matches.length ? (
            <li className="px-3 py-2 text-sm text-hint">No matching products</li>
          ) : (
            matches.map((p, i) => (
              <li
                key={p.id}
                role="option"
                aria-selected={i === highlight}
                onMouseDown={(e) => (e.preventDefault(), pick(p))}
                onMouseEnter={() => setHighlight(i)}
                className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm", i === highlight && "bg-pill")}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="block font-mono text-xs text-hint">{p.sku}</span>
                </span>
                {p.trackStock && (
                  <span className="tabular shrink-0 text-xs text-hint">
                    {p.onHand} {p.unit}
                  </span>
                )}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
