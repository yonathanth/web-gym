export const BUSINESS_TIME_ZONE = "Africa/Addis_Ababa";

const isoFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

export function businessToday(now: Date = new Date()): string {
  return isoFormatter.format(now);
}

function parse(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return format(d);
}

export function addMonths(iso: string, months: number): string {
  const d = parse(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return format(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

export type DurationUnit = "day" | "week" | "month" | "year";

export function periodEnd(start: string, value: number, unit: DurationUnit): string {
  const next = unit === "day" ? addDays(start, value) : unit === "week" ? addDays(start, value * 7) : unit === "month" ? addMonths(start, value) : addMonths(start, value * 12);
  return addDays(next, -1);
}

export function formatDuration(value: number, unit: DurationUnit): string {
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}
