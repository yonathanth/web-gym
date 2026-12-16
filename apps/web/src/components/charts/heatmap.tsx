"use client";

import type { HeatCell } from "@gym/shared";
import { useState } from "react";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const STEPS = 5;

export const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

function shade(level: number) {
  if (level === 0) return "var(--pill)";
  return `color-mix(in oklab, var(--brand-ink) ${Math.round((level / STEPS) * 100)}%, var(--brand-soft))`;
}

export function Heatmap({ cells }: { cells: HeatCell[] }) {
  const [hover, setHover] = useState<HeatCell | null>(null);
  const used = cells.filter((c) => c.count > 0).map((c) => c.hour);
  const first = Math.min(5, ...used);
  const last = Math.max(22, ...used);
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const max = Math.max(1, ...cells.map((c) => c.count));
  const count = (weekday: number, hour: number) => cells.find((c) => c.weekday === weekday && c.hour === hour)?.count ?? 0;
  const level = (n: number) => (n === 0 ? 0 : Math.max(1, Math.ceil((n / max) * STEPS)));

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0.5" aria-label="Check-ins by weekday and hour">
          <thead>
            <tr>
              <th />
              {hours.map((h) => (
                <th key={h} scope="col" className="px-0 pb-1 text-[10px] font-normal text-hint">
                  {h % 2 === 0 ? String(h).padStart(2, "0") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day, i) => (
              <tr key={day}>
                <th scope="row" className="pr-2 text-left text-xs font-normal text-hint">
                  {day}
                </th>
                {hours.map((h) => {
                  const n = count(i + 1, h);
                  return (
                    <td key={h} className="p-0">
                      <div
                        aria-label={`${DAY_NAMES[i]} ${hourLabel(h)}: ${n} check-ins`}
                        onMouseEnter={() => setHover({ weekday: i + 1, hour: h, count: n })}
                        onMouseLeave={() => setHover(null)}
                        className="size-6 rounded-[4px] ring-ink/60 hover:ring-2 sm:size-7"
                        style={{ background: shade(level(n)) }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-hint">
        <p aria-live="polite" className="tabular min-h-4">
          {hover ? `${DAY_NAMES[hover.weekday - 1]} ${hourLabel(hover.hour)}–${hourLabel(hover.hour + 1)}: ${hover.count} check-in${hover.count === 1 ? "" : "s"}` : "Hover a square for the count. Times are Addis Ababa time."}
        </p>
        <div className="flex items-center gap-1">
          <span>Fewer</span>
          {Array.from({ length: STEPS + 1 }, (_, l) => (
            <span key={l} className="size-3 rounded-[3px]" style={{ background: shade(l) }} />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}
