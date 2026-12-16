"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type BarDatum = { key: string; label: string; value: number };

const HEIGHT = 240;
const PAD = { top: 12, right: 8, bottom: 28, left: 56 };

function niceStep(span: number, count: number) {
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function BarChart({
  data,
  format,
  formatAxis,
  label,
  height = HEIGHT,
  renderTooltip,
}: {
  data: BarDatum[];
  format: (v: number) => string;
  formatAxis: (v: number) => string;
  label: string;
  height?: number;
  renderTooltip?: (d: BarDatum) => ReactNode;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const max = Math.max(0, ...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const step = niceStep(max - min || 1, 4);
  const top = Math.ceil(max / step) * step || step;
  const bottom = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let t = bottom; t <= top + step / 2; t += step) ticks.push(t);

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ((top - v) / (top - bottom)) * plotH;
  const slot = data.length ? plotW / data.length : 0;
  const barW = Math.max(2, Math.min(28, slot - 2));
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 64))));
  const active = hover === null ? null : data[hover];

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} className="overflow-visible" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-neutral-300" : "stroke-separator-subtle"} strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-hint text-[11px] tabular-nums">
                {formatAxis(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = PAD.left + i * slot + (slot - barW) / 2;
            const y0 = y(0);
            const y1 = y(d.value);
            const h = Math.abs(y1 - y0);
            const r = Math.min(4, barW / 2, h);
            const up = d.value >= 0;
            const yTop = up ? y1 : y0;
            const path = !h
              ? ""
              : up
                ? `M${x},${y0} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${y0} Z`
                : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 - r} V${y0} Z`;
            return (
              <g key={d.key}>
                {path && <path d={path} className={cn("transition-opacity", up ? "fill-brand" : "fill-danger", hover !== null && hover !== i && "opacity-40")} />}
                {i % every === 0 && (
                  <text x={x + barW / 2} y={height - 8} textAnchor="middle" className="fill-hint text-[11px]">
                    {d.label}
                  </text>
                )}
                <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={-1} />
              </g>
            );
          })}
        </svg>
      )}
      {active && hover !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl border border-separator bg-surface px-3 py-2 text-[13px] whitespace-nowrap shadow-pop"
          style={{ left: Math.min(Math.max(PAD.left + hover * slot + slot / 2, 70), width - 70), top: 0 }}
        >
          {renderTooltip ? (
            renderTooltip(active)
          ) : (
            <>
              <p className="text-hint">{active.label}</p>
              <p className="tabular font-semibold">{format(active.value)}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function HBarList({ rows, format, empty = "Nothing in this range." }: { rows: { key: string; label: ReactNode; value: number; hint?: ReactNode }[]; format: (v: number) => string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  if (!rows.length) return <p className="text-sm text-hint">{empty}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {r.label}
              {r.hint && <span className="ml-2 text-xs text-hint">{r.hint}</span>}
            </span>
            <span className="tabular shrink-0 font-medium">{format(r.value)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-pill">
            <div className={cn("h-full rounded-full", r.value < 0 ? "bg-danger" : "bg-brand")} style={{ width: `${(Math.abs(r.value) / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
