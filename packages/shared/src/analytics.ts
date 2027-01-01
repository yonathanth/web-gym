import { z } from "zod";
import type { FiscalSummary } from "./fiscal.js";
import { addDays, daysBetween } from "./dates.js";
import type { PaymentMethod } from "./finance.js";
import type { Area } from "./members.js";

export const MAX_REPORT_DAYS = 1_100;

export const GROUP_BY = { day: "Day", week: "Week", month: "Month" } as const;
export type GroupBy = keyof typeof GROUP_BY;

export const reportRangeSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((r) => r.from <= r.to, { message: "The start date must be on or before the end date.", path: ["from"] })
  .refine((r) => daysBetween(r.from, r.to) <= MAX_REPORT_DAYS, { message: "Pick a range of up to three years.", path: ["to"] });
export type ReportRange = z.output<typeof reportRangeSchema>;

export const salesReportQuerySchema = z
  .object({ from: z.iso.date(), to: z.iso.date(), groupBy: z.enum(["day", "week", "month"]).default("day") })
  .refine((r) => r.from <= r.to, { message: "The start date must be on or before the end date.", path: ["from"] })
  .refine((r) => daysBetween(r.from, r.to) <= MAX_REPORT_DAYS, { message: "Pick a range of up to three years.", path: ["to"] });

export const membershipReportQuerySchema = z
  .object({ from: z.iso.date(), to: z.iso.date(), expiringDays: z.coerce.number().int().min(1).max(90).default(14) })
  .refine((r) => r.from <= r.to, { message: "The start date must be on or before the end date.", path: ["from"] })
  .refine((r) => daysBetween(r.from, r.to) <= MAX_REPORT_DAYS, { message: "Pick a range of up to three years.", path: ["to"] });

export const REPORT_EXPORTS = {
  daily: "Daily sales",
  vat: "VAT",
  products: "Products",
  categories: "Revenue by category",
  staff: "Revenue by staff",
  expenses: "Expenses",
  memberships: "Memberships",
} as const;
export type ReportExport = keyof typeof REPORT_EXPORTS;

export function periodStart(date: string, groupBy: GroupBy): string {
  if (groupBy === "day") return date;
  if (groupBy === "month") return `${date.slice(0, 8)}01`;
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
}

export function periodsIn(from: string, to: string, groupBy: GroupBy): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const p = periodStart(d, groupBy);
    if (out[out.length - 1] !== p) out.push(p);
  }
  return out;
}

export type Totals = {
  saleCount: number;
  gross: number;
  discount: number;
  sales: number;
  refunds: number;
  net: number;
  tax: number;
  netExTax: number;
  cost: number;
  grossProfit: number;
};

/** Payments from before the app, brought in by an import. Kept apart from net sales and VAT. */
export type PastTotals = { count: number; total: number };
export type SeriesPoint = Totals & { period: string; past: number };
export type CategoryRow = { key: string; label: string; kind: "product" | "membership" | "day_pass"; quantity: number; net: number; tax: number; total: number; cost: number };
export type StaffRow = { user: { id: string; fullName: string }; saleCount: number; sales: number; refunds: number; net: number };
export type ProductRow = { id: string; sku: string; name: string; category: string | null; quantity: number; net: number; tax: number; total: number; cost: number; margin: number };

export type SalesReport = {
  from: string;
  to: string;
  groupBy: GroupBy;
  totals: Totals;
  expenses: number;
  past: PastTotals & { byService: { service: string; count: number; total: number }[] };
  series: SeriesPoint[];
  byCategory: CategoryRow[];
  byMethod: Record<PaymentMethod, number>;
  byStaff: StaffRow[];
  topProducts: ProductRow[];
};

export type DailyRow = Totals & { date: string; closed: boolean; payments: Record<PaymentMethod, number>; expenses: number; past: number };
export type DailyReport = { from: string; to: string; rows: DailyRow[]; totals: Omit<DailyRow, "date" | "closed"> };

export type VatRow = { rateBp: number; net: number; tax: number; total: number };
export type VatReport = { from: string; to: string; byRate: VatRow[]; totals: { net: number; tax: number; total: number } };

export type ExpiringMembership = {
  id: string;
  number: string;
  owner: { id: string; fullName: string; memberNumber: string; phone: string | null };
  planName: string;
  endDate: string;
  daysLeft: number;
};

export type PlanRevenueRow = { planName: string; sold: number; refunded: number; total: number };

export type MembershipReport = {
  from: string;
  to: string;
  activeNow: number;
  activeMembersNow: number;
  activeAtStart: number;
  sold: number;
  newMembers: number;
  renewals: number;
  expired: number;
  churned: number;
  churnRate: number | null;
  byPlan: PlanRevenueRow[];
  expiring: ExpiringMembership[];
  expiringDays: number;
};

export type HeatCell = { weekday: number; hour: number; count: number };
export type CheckInReport = {
  from: string;
  to: string;
  allowed: number;
  denied: number;
  uniqueMembers: number;
  passEntries: number;
  byArea: Record<Area, number>;
  cells: HeatCell[];
  busiest: HeatCell | null;
};

export type LowStockItem = { id: string; name: string; sku: string; onHand: number; reorderLevel: number };

export type Dashboard = {
  today: string;
  money: {
    today: { net: number; saleCount: number; tax: number; past: number };
    yesterday: { net: number; saleCount: number; past: number };
    monthToDate: { net: number; saleCount: number; past: number };
    lastMonthToDate: { net: number; past: number };
    last14: { date: string; net: number; past: number }[];
    byMethodToday: Record<PaymentMethod, number>;
  } | null;
  members: { activeMemberships: number; checkInsToday: number; deniedToday: number; expiringWeek: number; pendingPayment: number; expiringSoon: ExpiringMembership[] } | null;
  stock: { lowCount: number; items: LowStockItem[] } | null;
  cash: { openDrawers: number; unclosedPastDays: number } | null;
  fiscal: FiscalSummary | null;
  receivables: { total: number; count: number; overdue: number; overdueCount: number } | null;
  system: { lastBackupAt: string | null; lastUsbCopyAt: string | null; warnings: string[] } | null;
};

export function zeroTotals(): Totals {
  return { saleCount: 0, gross: 0, discount: 0, sales: 0, refunds: 0, net: 0, tax: 0, netExTax: 0, cost: 0, grossProfit: 0 };
}

export function addTotals(a: Totals, b: Totals): Totals {
  const out = zeroTotals();
  for (const k of Object.keys(out) as (keyof Totals)[]) out[k] = a[k] + b[k];
  return out;
}
