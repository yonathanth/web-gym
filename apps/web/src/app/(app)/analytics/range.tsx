"use client";

import { addDays, addMonths, businessToday, daysBetween, MAX_REPORT_DAYS, periodStart, type ReportExport } from "@gym/shared";
import { FileSpreadsheet, Printer } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Button, Chip } from "@/components/ui";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { download, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useCan } from "@/lib/session";

export type Range = { from: string; to: string; preset: PresetKey | "custom" };
type PresetKey = "today" | "yesterday" | "7d" | "30d" | "month" | "last_month" | "year" | "12m";

const PRESETS: { key: PresetKey; label: string; range: (today: string) => [string, string] }[] = [
  { key: "today", label: "Today", range: (t) => [t, t] },
  { key: "yesterday", label: "Yesterday", range: (t) => [addDays(t, -1), addDays(t, -1)] },
  { key: "7d", label: "Last 7 days", range: (t) => [addDays(t, -6), t] },
  { key: "30d", label: "Last 30 days", range: (t) => [addDays(t, -29), t] },
  { key: "month", label: "This month", range: (t) => [periodStart(t, "month"), t] },
  {
    key: "last_month",
    label: "Last month",
    range: (t) => {
      const start = periodStart(addMonths(t, -1), "month");
      return [start, addDays(periodStart(t, "month"), -1)];
    },
  },
  { key: "year", label: "This year", range: (t) => [`${t.slice(0, 4)}-01-01`, t] },
  { key: "12m", label: "Last 12 months", range: (t) => [addDays(addMonths(t, -12), 1), t] },
];

const RangeContext = createContext<{ range: Range; setRange: (r: Range) => void; businessName: string } | null>(null);

export function RangeProvider({ businessName, children }: { businessName: string; children: ReactNode }) {
  const today = businessToday();
  const [from, to] = PRESETS[3]!.range(today);
  const [range, setRange] = useState<Range>({ from, to, preset: "30d" });
  return <RangeContext.Provider value={{ range, setRange, businessName }}>{children}</RangeContext.Provider>;
}

export function useRange() {
  const ctx = useContext(RangeContext);
  if (!ctx) throw new Error("useRange outside RangeProvider");
  return ctx;
}

export const rangeQuery = (r: Range) => `from=${r.from}&to=${r.to}`;
export const rangeLabel = (r: Range) => (r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)} – ${formatDate(r.to)}`);

export function RangeBar({ children }: { children?: ReactNode }) {
  const { range, setRange } = useRange();
  const today = businessToday();
  const [draft, setDraft] = useState({ from: range.from, to: range.to });
  const invalid = !draft.from || !draft.to || draft.from > draft.to || daysBetween(draft.from, draft.to) > MAX_REPORT_DAYS;

  return (
    <div className="mb-6 flex flex-col gap-3 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map((p) => (
          <Chip
            key={p.key}
            selected={range.preset === p.key}
            onClick={() => {
              const [from, to] = p.range(today);
              setDraft({ from, to });
              setRange({ from, to, preset: p.key });
            }}
          >
            {p.label}
          </Chip>
        ))}
        <Chip selected={range.preset === "custom"} onClick={() => setRange({ ...range, preset: "custom" })}>
          Custom
        </Chip>
        {children && <div className="ml-auto flex flex-wrap gap-2">{children}</div>}
      </div>
      {range.preset === "custom" && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalid) setRange({ ...draft, preset: "custom" });
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-hint">From</span>
            <Input type="date" value={draft.from} max={today} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className="w-44" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-hint">To</span>
            <Input type="date" value={draft.to} max={today} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className="w-44" />
          </label>
          <Button type="submit" variant="secondary" disabled={invalid}>
            Apply
          </Button>
          {invalid && draft.from && draft.to && <p className="pb-3 text-[13px] text-danger">Pick a start on or before the end, up to three years.</p>}
        </form>
      )}
    </div>
  );
}

export function ReportActions({ report, print = true }: { report?: ReportExport; print?: boolean }) {
  const can = useCan();
  const { range } = useRange();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <>
      {report && can("reports.export") && (
        <Button
          variant="secondary"
          size="sm"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await download(`/exports/reports/${report}?${rangeQuery(range)}`);
            } catch (e) {
              toast((e as ApiError).message, "error");
            } finally {
              setBusy(false);
            }
          }}
        >
          <FileSpreadsheet /> Excel
        </Button>
      )}
      {print && (
        <Button variant="secondary" size="sm" onClick={() => window.print()}>
          <Printer /> Print / PDF
        </Button>
      )}
    </>
  );
}

export function PrintHeading({ title }: { title: string }) {
  const { range, businessName } = useRange();
  return (
    <div className="mb-4 hidden print:block">
      <p className="text-xs text-neutral-500">{businessName}</p>
      <h1 className="text-xl font-bold">{title}</h1>
      <p className="text-sm text-neutral-600">
        {rangeLabel(range)} · amounts in ETB · printed {new Date().toLocaleString("en-GB")}
      </p>
    </div>
  );
}
