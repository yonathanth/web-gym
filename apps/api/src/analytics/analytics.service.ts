import { existsSync, readFileSync } from "node:fs";
import { Inject, Injectable } from "@nestjs/common";
import {
  addDays,
  addMonths,
  addTotals,
  AREAS,
  businessToday,
  daysBetween,
  emptyByMethod,
  formatMembershipNumber,
  formatMemberNumber,
  periodStart,
  periodsIn,
  zeroTotals,
  type Area,
  type CategoryRow,
  type CheckInReport,
  type DailyReport,
  type DailyRow,
  type Dashboard,
  type GroupBy,
  type MembershipReport,
  type PastTotals,
  type Permission,
  type PaymentMethod,
  type ProductRow,
  type SalesReport,
  type StaffRow,
  type Totals,
  type VatReport,
} from "@gym/shared";
import type { AuthContext } from "../auth/auth.types.js";
import { ENV } from "../config/config.module.js";
import type { Env } from "../config/env.js";
import { isoDate } from "../members/status.js";
import { FiscalService } from "../fiscal/fiscal.service.js";
import { SettlementService } from "../sales/settlement.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

type DayFacts = { totals: Totals; payments: Record<PaymentMethod, number>; expenses: number; past: PastTotals };

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

function finish(t: Totals): Totals {
  t.net = t.sales - t.refunds;
  t.netExTax = t.net - t.tax;
  t.grossProfit = t.netExTax - t.cost;
  return t;
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    private readonly fiscal: FiscalService,
    private readonly settlement: SettlementService,
  ) {}

  async facts(from: string, to: string): Promise<Map<string, DayFacts>> {
    const sales = await this.prisma.$queryRaw<{ d: Date; c: number; gross: bigint; discount: bigint; total: bigint; tax: bigint }[]>`
      SELECT business_date AS d, count(*)::int AS c, sum(subtotal)::bigint AS gross, sum(discount)::bigint AS discount, sum(total)::bigint AS total, sum(tax)::bigint AS tax
      FROM sales WHERE business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const refunds = await this.prisma.$queryRaw<{ d: Date; total: bigint; tax: bigint }[]>`
      SELECT business_date AS d, sum(total)::bigint AS total, sum(tax)::bigint AS tax
      FROM refunds WHERE business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const debits = await this.prisma.$queryRaw<{ d: Date; total: bigint; tax: bigint }[]>`
      SELECT business_date AS d, sum(total)::bigint AS total, sum(tax)::bigint AS tax
      FROM debit_notes WHERE business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const saleCost = await this.prisma.$queryRaw<{ d: Date; cost: bigint }[]>`
      SELECT s.business_date AS d, sum(l.cost_total)::bigint AS cost
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const refundCost = await this.prisma.$queryRaw<{ d: Date; cost: bigint }[]>`
      SELECT r.business_date AS d, sum(l.cost_total)::bigint AS cost
      FROM refund_lines l JOIN refunds r ON r.id = l.refund_id WHERE r.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const payments = await this.prisma.$queryRaw<{ d: Date; method: PaymentMethod; amount: bigint }[]>`
      SELECT business_date AS d, method::text AS method, sum(amount)::bigint AS amount
      FROM payments WHERE business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2`;
    const expenses = await this.prisma.$queryRaw<{ d: Date; amount: bigint }[]>`
      SELECT business_date AS d, sum(amount)::bigint AS amount
      FROM expenses WHERE business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;

    const past = await this.prisma.$queryRaw<{ d: Date; c: number; amount: bigint }[]>`
      SELECT date AS d, count(*)::int AS c, sum(amount)::bigint AS amount
      FROM past_invoices WHERE amount IS NOT NULL AND date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;

    const map = new Map<string, DayFacts>();
    const at = (d: Date) => {
      const key = isoDate(d);
      let f = map.get(key);
      if (!f) map.set(key, (f = { totals: zeroTotals(), payments: emptyByMethod(), expenses: 0, past: { count: 0, total: 0 } }));
      return f;
    };
    for (const r of sales) {
      const t = at(r.d).totals;
      t.saleCount = r.c;
      t.gross = n(r.gross);
      t.discount = n(r.discount);
      t.sales = n(r.total);
      t.tax += n(r.tax);
    }
    for (const r of refunds) {
      const t = at(r.d).totals;
      t.refunds = n(r.total);
      t.tax -= n(r.tax);
    }
    for (const r of debits) {
      const t = at(r.d).totals;
      t.gross += n(r.total);
      t.sales += n(r.total);
      t.tax += n(r.tax);
    }
    for (const r of saleCost) at(r.d).totals.cost += n(r.cost);
    for (const r of refundCost) at(r.d).totals.cost -= n(r.cost);
    for (const r of payments) at(r.d).payments[r.method] += n(r.amount);
    for (const r of expenses) at(r.d).expenses = n(r.amount);
    for (const r of past) at(r.d).past = { count: r.c, total: n(r.amount) };
    for (const f of map.values()) finish(f.totals);
    return map;
  }

  private sumFacts(facts: Map<string, DayFacts>): Totals {
    let t = zeroTotals();
    for (const f of facts.values()) t = addTotals(t, f.totals);
    return t;
  }

  async sales(from: string, to: string, groupBy: GroupBy): Promise<SalesReport> {
    const facts = await this.facts(from, to);
    const buckets = new Map(periodsIn(from, to, groupBy).map((p) => [p, { totals: zeroTotals(), past: 0 }]));
    let expenses = 0;
    const past = { count: 0, total: 0 };
    const byMethod = emptyByMethod();
    for (const [date, f] of facts) {
      const key = periodStart(date, groupBy);
      const bucket = buckets.get(key);
      buckets.set(key, { totals: addTotals(bucket?.totals ?? zeroTotals(), f.totals), past: (bucket?.past ?? 0) + f.past.total });
      expenses += f.expenses;
      past.count += f.past.count;
      past.total += f.past.total;
      for (const m of Object.keys(byMethod) as PaymentMethod[]) byMethod[m] += f.payments[m];
    }
    const [byCategory, byStaff, topProducts, byService] = await Promise.all([this.categories(from, to), this.staff(from, to), this.products(from, to), this.pastByService(from, to)]);
    return {
      from,
      to,
      groupBy,
      totals: this.sumFacts(facts),
      expenses,
      past: { ...past, byService },
      series: [...buckets].map(([period, b]) => ({ period, ...b.totals, past: b.past })),
      byCategory,
      byMethod,
      byStaff,
      topProducts: topProducts.slice(0, 10),
    };
  }

  private async pastByService(from: string, to: string) {
    const rows = await this.prisma.$queryRaw<{ service: string; c: number; total: bigint }[]>`
      SELECT coalesce(m.plan_name, p.service) AS service, count(*)::int AS c, sum(p.amount)::bigint AS total
      FROM past_invoices p LEFT JOIN memberships m ON m.id = p.membership_id
      WHERE p.amount IS NOT NULL AND p.date BETWEEN ${from}::date AND ${to}::date GROUP BY 1 ORDER BY 3 DESC`;
    return rows.map((r) => ({ service: r.service, count: r.c, total: n(r.total) }));
  }

  async daily(from: string, to: string): Promise<DailyReport> {
    const facts = await this.facts(from, to);
    const closed = await this.prisma.businessDay.findMany({ where: { date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, select: { date: true } });
    const closedSet = new Set(closed.map((c) => isoDate(c.date)));
    const rows: DailyRow[] = [];
    const totals = { ...zeroTotals(), payments: emptyByMethod(), expenses: 0, past: 0 };
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const f = facts.get(d) ?? { totals: zeroTotals(), payments: emptyByMethod(), expenses: 0, past: { count: 0, total: 0 } };
      rows.push({ date: d, closed: closedSet.has(d), ...f.totals, payments: f.payments, expenses: f.expenses, past: f.past.total });
      Object.assign(totals, addTotals(totals, f.totals));
      totals.expenses += f.expenses;
      totals.past += f.past.total;
      for (const m of Object.keys(totals.payments) as PaymentMethod[]) totals.payments[m] += f.payments[m];
    }
    return { from, to, rows, totals };
  }

  async categories(from: string, to: string): Promise<CategoryRow[]> {
    type Row = { kind: CategoryRow["kind"]; category_id: string | null; category: string | null; qty: number; net: bigint; tax: bigint; total: bigint; cost: bigint };
    const sold = await this.prisma.$queryRaw<Row[]>`
      SELECT l.kind::text AS kind, c.id AS category_id, c.name AS category, sum(l.quantity)::int AS qty,
        sum(l.net)::bigint AS net, sum(l.tax)::bigint AS tax, sum(l.total)::bigint AS total, sum(l.cost_total)::bigint AS cost
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id
      LEFT JOIN products p ON p.id = l.product_id LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE s.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2, 3`;
    const returned = await this.prisma.$queryRaw<Row[]>`
      SELECT l.kind::text AS kind, c.id AS category_id, c.name AS category, sum(rl.quantity)::int AS qty,
        sum(rl.net)::bigint AS net, sum(rl.tax)::bigint AS tax, sum(rl.total)::bigint AS total, sum(rl.cost_total)::bigint AS cost
      FROM refund_lines rl JOIN refunds r ON r.id = rl.refund_id JOIN sale_lines l ON l.id = rl.sale_line_id
      LEFT JOIN products p ON p.id = l.product_id LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE r.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2, 3`;
    const charged = await this.prisma.$queryRaw<Row[]>`
      SELECT l.kind::text AS kind, c.id AS category_id, c.name AS category, 0 AS qty,
        sum(dl.net)::bigint AS net, sum(dl.tax)::bigint AS tax, sum(dl.total)::bigint AS total, 0::bigint AS cost
      FROM debit_note_lines dl JOIN debit_notes d ON d.id = dl.debit_note_id JOIN sale_lines l ON l.id = dl.sale_line_id
      LEFT JOIN products p ON p.id = l.product_id LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE d.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2, 3`;
    const rows = new Map<string, CategoryRow>();
    const label = (r: Row) => (r.kind === "membership" ? "Memberships" : r.kind === "day_pass" ? "Day passes" : (r.category ?? "Uncategorized"));
    for (const [list, sign] of [[sold, 1], [charged, 1], [returned, -1]] as const) {
      for (const r of list) {
        const key = r.kind === "product" ? `product:${r.category_id ?? "none"}` : r.kind;
        const row = rows.get(key) ?? { key, label: label(r), kind: r.kind, quantity: 0, net: 0, tax: 0, total: 0, cost: 0 };
        row.quantity += sign * r.qty;
        row.net += sign * n(r.net);
        row.tax += sign * n(r.tax);
        row.total += sign * n(r.total);
        row.cost += sign * n(r.cost);
        rows.set(key, row);
      }
    }
    return [...rows.values()].sort((a, b) => b.total - a.total);
  }

  async staff(from: string, to: string): Promise<StaffRow[]> {
    const range = { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) };
    const [sales, refunds, debits] = await Promise.all([
      this.prisma.sale.groupBy({ by: ["cashierId"], where: { businessDate: range }, _sum: { total: true }, _count: { _all: true } }),
      this.prisma.refund.groupBy({ by: ["createdById"], where: { businessDate: range }, _sum: { total: true } }),
      this.prisma.debitNote.groupBy({ by: ["createdById"], where: { businessDate: range }, _sum: { total: true } }),
    ]);
    const ids = [...new Set([...sales.map((s) => s.cashierId), ...refunds.map((r) => r.createdById), ...debits.map((d) => d.createdById)])];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
    return ids
      .map((id) => {
        const s = sales.find((x) => x.cashierId === id);
        const r = refunds.find((x) => x.createdById === id);
        const salesTotal = (s?._sum.total ?? 0) + (debits.find((x) => x.createdById === id)?._sum.total ?? 0);
        const refundTotal = r?._sum.total ?? 0;
        return { user: users.find((u) => u.id === id) ?? { id, fullName: "Unknown" }, saleCount: s?._count._all ?? 0, sales: salesTotal, refunds: refundTotal, net: salesTotal - refundTotal };
      })
      .sort((a, b) => b.net - a.net);
  }

  async products(from: string, to: string): Promise<ProductRow[]> {
    type Row = { id: string; sku: string; name: string; category: string | null; qty: number; net: bigint; tax: bigint; total: bigint; cost: bigint };
    const sold = await this.prisma.$queryRaw<Row[]>`
      SELECT p.id, p.sku, p.name, c.name AS category, sum(l.quantity)::int AS qty, sum(l.net)::bigint AS net, sum(l.tax)::bigint AS tax,
        sum(l.total)::bigint AS total, sum(l.cost_total)::bigint AS cost
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id JOIN products p ON p.id = l.product_id LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE s.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2, 3, 4`;
    const returned = await this.prisma.$queryRaw<Row[]>`
      SELECT p.id, p.sku, p.name, c.name AS category, sum(rl.quantity)::int AS qty, sum(rl.net)::bigint AS net, sum(rl.tax)::bigint AS tax,
        sum(rl.total)::bigint AS total, sum(rl.cost_total)::bigint AS cost
      FROM refund_lines rl JOIN refunds r ON r.id = rl.refund_id JOIN sale_lines l ON l.id = rl.sale_line_id
      JOIN products p ON p.id = l.product_id LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE r.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2, 3, 4`;
    const charged = await this.prisma.$queryRaw<Row[]>`
      SELECT p.id, p.sku, p.name, c.name AS category, 0 AS qty, sum(dl.net)::bigint AS net, sum(dl.tax)::bigint AS tax,
        sum(dl.total)::bigint AS total, 0::bigint AS cost
      FROM debit_note_lines dl JOIN debit_notes d ON d.id = dl.debit_note_id JOIN sale_lines l ON l.id = dl.sale_line_id
      JOIN products p ON p.id = l.product_id LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE d.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2, 3, 4`;
    const rows = new Map<string, ProductRow>();
    for (const [list, sign] of [[sold, 1], [charged, 1], [returned, -1]] as const) {
      for (const r of list) {
        const row = rows.get(r.id) ?? { id: r.id, sku: r.sku, name: r.name, category: r.category, quantity: 0, net: 0, tax: 0, total: 0, cost: 0, margin: 0 };
        row.quantity += sign * r.qty;
        row.net += sign * n(r.net);
        row.tax += sign * n(r.tax);
        row.total += sign * n(r.total);
        row.cost += sign * n(r.cost);
        row.margin = row.net - row.cost;
        rows.set(r.id, row);
      }
    }
    return [...rows.values()].sort((a, b) => b.net - a.net || b.quantity - a.quantity);
  }

  async vat(from: string, to: string): Promise<VatReport> {
    type Row = { rate: number; net: bigint; tax: bigint; total: bigint };
    const sold = await this.prisma.$queryRaw<Row[]>`
      SELECT l.tax_rate_bp AS rate, sum(l.net)::bigint AS net, sum(l.tax)::bigint AS tax, sum(l.total)::bigint AS total
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const returned = await this.prisma.$queryRaw<Row[]>`
      SELECT l.tax_rate_bp AS rate, sum(rl.net)::bigint AS net, sum(rl.tax)::bigint AS tax, sum(rl.total)::bigint AS total
      FROM refund_lines rl JOIN refunds r ON r.id = rl.refund_id JOIN sale_lines l ON l.id = rl.sale_line_id
      WHERE r.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const charged = await this.prisma.$queryRaw<Row[]>`
      SELECT l.tax_rate_bp AS rate, sum(dl.net)::bigint AS net, sum(dl.tax)::bigint AS tax, sum(dl.total)::bigint AS total
      FROM debit_note_lines dl JOIN debit_notes d ON d.id = dl.debit_note_id JOIN sale_lines l ON l.id = dl.sale_line_id
      WHERE d.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const rates = new Map<number, { rateBp: number; net: number; tax: number; total: number }>();
    for (const [list, sign] of [[sold, 1], [charged, 1], [returned, -1]] as const) {
      for (const r of list) {
        const row = rates.get(r.rate) ?? { rateBp: r.rate, net: 0, tax: 0, total: 0 };
        row.net += sign * n(r.net);
        row.tax += sign * n(r.tax);
        row.total += sign * n(r.total);
        rates.set(r.rate, row);
      }
    }
    const byRate = [...rates.values()].sort((a, b) => b.rateBp - a.rateBp);
    return {
      from,
      to,
      byRate,
      totals: byRate.reduce((a, r) => ({ net: a.net + r.net, tax: a.tax + r.tax, total: a.total + r.total }), { net: 0, tax: 0, total: 0 }),
    };
  }

  async memberships(from: string, to: string, expiringDays: number): Promise<MembershipReport> {
    const today = businessToday();
    const lastExpired = to < today ? to : addDays(today, -1);
    const [now] = await this.prisma.$queryRaw<{ memberships: number; members: number }[]>`
      SELECT count(DISTINCT m.id)::int AS memberships, count(DISTINCT mm.member_id)::int AS members
      FROM memberships m LEFT JOIN membership_members mm ON mm.membership_id = m.id AND mm.removed_at IS NULL
      WHERE m.state = 'active' AND m.start_date <= ${today}::date AND m.end_date >= ${today}::date`;
    const [atStart] = await this.prisma.$queryRaw<{ c: number }[]>`
      SELECT count(*)::int AS c FROM memberships m
      WHERE m.activated_at IS NOT NULL AND m.start_date <= ${from}::date AND m.end_date >= ${from}::date
        AND (m.state = 'active' OR m.cancelled_at >= ${from}::date)`;
    const [sold] = await this.prisma.$queryRaw<{ total: number; renewals: number }[]>`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM memberships o WHERE o.owner_id = m.owner_id AND o.id <> m.id AND o.activated_at < m.activated_at
        ))::int AS renewals
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id JOIN memberships m ON m.id = l.membership_id
      WHERE l.kind = 'membership' AND s.business_date BETWEEN ${from}::date AND ${to}::date`;
    const [ended] = lastExpired < from
      ? [{ expired: 0, churned: 0 }]
      : await this.prisma.$queryRaw<{ expired: number; churned: number }[]>`
          SELECT count(*)::int AS expired,
            count(*) FILTER (WHERE NOT EXISTS (
              SELECT 1 FROM memberships o WHERE o.owner_id = m.owner_id AND o.id <> m.id AND o.state = 'active' AND o.end_date > m.end_date
            ))::int AS churned
          FROM memberships m WHERE m.state = 'active' AND m.end_date BETWEEN ${from}::date AND ${lastExpired}::date`;
    const plans = await this.prisma.$queryRaw<{ plan: string; sold: number; total: bigint }[]>`
      SELECT m.plan_name AS plan, count(*)::int AS sold, sum(l.total)::bigint AS total
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id JOIN memberships m ON m.id = l.membership_id
      WHERE l.kind = 'membership' AND s.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const planRefunds = await this.prisma.$queryRaw<{ plan: string; refunded: number; total: bigint }[]>`
      SELECT m.plan_name AS plan, count(*)::int AS refunded, sum(rl.total)::bigint AS total
      FROM refund_lines rl JOIN refunds r ON r.id = rl.refund_id JOIN sale_lines l ON l.id = rl.sale_line_id JOIN memberships m ON m.id = l.membership_id
      WHERE r.business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const expiring = await this.expiring(today, expiringDays, 200);

    const byPlan = new Map<string, { planName: string; sold: number; refunded: number; total: number }>();
    for (const p of plans) byPlan.set(p.plan, { planName: p.plan, sold: p.sold, refunded: 0, total: n(p.total) });
    for (const p of planRefunds) {
      const row = byPlan.get(p.plan) ?? { planName: p.plan, sold: 0, refunded: 0, total: 0 };
      row.refunded += p.refunded;
      row.total -= n(p.total);
      byPlan.set(p.plan, row);
    }
    const startCount = atStart?.c ?? 0;
    return {
      from,
      to,
      activeNow: now?.memberships ?? 0,
      activeMembersNow: now?.members ?? 0,
      activeAtStart: startCount,
      sold: sold?.total ?? 0,
      newMembers: (sold?.total ?? 0) - (sold?.renewals ?? 0),
      renewals: sold?.renewals ?? 0,
      expired: ended?.expired ?? 0,
      churned: ended?.churned ?? 0,
      churnRate: startCount ? (ended?.churned ?? 0) / startCount : null,
      byPlan: [...byPlan.values()].sort((a, b) => b.total - a.total),
      expiring,
      expiringDays,
    };
  }

  private async expiring(today: string, days: number, limit: number) {
    const rows = await this.prisma.$queryRaw<{ id: string; number: number; plan_name: string; end_date: Date; owner_id: string; full_name: string; member_number: number; phone: string | null }[]>`
      SELECT m.id, m.number, m.plan_name, m.end_date, o.id AS owner_id, o.full_name, o.member_number, o.phone
      FROM memberships m JOIN members o ON o.id = m.owner_id
      WHERE m.state = 'active' AND m.start_date <= ${today}::date AND m.end_date BETWEEN ${today}::date AND ${addDays(today, days)}::date
        AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.owner_id = m.owner_id AND x.id <> m.id AND x.state <> 'cancelled' AND x.end_date > m.end_date)
      ORDER BY m.end_date, o.full_name LIMIT ${limit}`;
    return rows.map((r) => ({
      id: r.id,
      number: formatMembershipNumber(r.number),
      owner: { id: r.owner_id, fullName: r.full_name, memberNumber: formatMemberNumber(r.member_number), phone: r.phone },
      planName: r.plan_name,
      endDate: isoDate(r.end_date),
      daysLeft: daysBetween(today, isoDate(r.end_date)),
    }));
  }

  async checkIns(from: string, to: string): Promise<CheckInReport> {
    const cells = await this.prisma.$queryRaw<{ weekday: number; hour: number; count: number }[]>`
      SELECT extract(isodow FROM (at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Addis_Ababa')::int AS weekday,
        extract(hour FROM (at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Addis_Ababa')::int AS hour, count(*)::int AS count
      FROM check_ins WHERE allowed AND business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2`;
    const [stats] = await this.prisma.$queryRaw<{ allowed: number; denied: number; members: number; passes: number }[]>`
      SELECT count(*) FILTER (WHERE allowed)::int AS allowed, count(*) FILTER (WHERE NOT allowed)::int AS denied,
        count(DISTINCT member_id) FILTER (WHERE allowed)::int AS members, count(*) FILTER (WHERE allowed AND day_pass_id IS NOT NULL)::int AS passes
      FROM check_ins WHERE business_date BETWEEN ${from}::date AND ${to}::date`;
    const areas = await this.prisma.$queryRaw<{ area: Area; c: number }[]>`
      SELECT area::text AS area, count(*)::int AS c FROM check_ins WHERE allowed AND business_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`;
    const byArea = Object.fromEntries(Object.keys(AREAS).map((a) => [a, areas.find((x) => x.area === a)?.c ?? 0])) as Record<Area, number>;
    const busiest = cells.reduce<(typeof cells)[number] | null>((best, c) => (!best || c.count > best.count ? c : best), null);
    return {
      from,
      to,
      allowed: stats?.allowed ?? 0,
      denied: stats?.denied ?? 0,
      uniqueMembers: stats?.members ?? 0,
      passEntries: stats?.passes ?? 0,
      byArea,
      cells,
      busiest,
    };
  }

  private async netBetween(from: string, to: string) {
    const [r] = await this.prisma.$queryRaw<{ sales: bigint; debits: bigint; refunds: bigint; c: number; tax: bigint; dtax: bigint; rtax: bigint; past: bigint }[]>`
      SELECT (SELECT coalesce(sum(total), 0) FROM sales WHERE business_date BETWEEN ${from}::date AND ${to}::date)::bigint AS sales,
        (SELECT coalesce(sum(total), 0) FROM debit_notes WHERE business_date BETWEEN ${from}::date AND ${to}::date)::bigint AS debits,
        (SELECT coalesce(sum(tax), 0) FROM debit_notes WHERE business_date BETWEEN ${from}::date AND ${to}::date)::bigint AS dtax,
        (SELECT count(*) FROM sales WHERE business_date BETWEEN ${from}::date AND ${to}::date)::int AS c,
        (SELECT coalesce(sum(tax), 0) FROM sales WHERE business_date BETWEEN ${from}::date AND ${to}::date)::bigint AS tax,
        (SELECT coalesce(sum(total), 0) FROM refunds WHERE business_date BETWEEN ${from}::date AND ${to}::date)::bigint AS refunds,
        (SELECT coalesce(sum(tax), 0) FROM refunds WHERE business_date BETWEEN ${from}::date AND ${to}::date)::bigint AS rtax,
        (SELECT coalesce(sum(amount), 0) FROM past_invoices WHERE date BETWEEN ${from}::date AND ${to}::date)::bigint AS past`;
    return { net: n(r?.sales) + n(r?.debits) - n(r?.refunds), saleCount: r?.c ?? 0, tax: n(r?.tax) + n(r?.dtax) - n(r?.rtax), past: n(r?.past) };
  }

  async dashboard(auth: AuthContext): Promise<Dashboard> {
    const can = (...p: Permission[]) => p.some((x) => auth.user.permissionSet.has(x));
    const today = businessToday();
    return {
      today,
      money: can("finance.view", "analytics.view") ? await this.moneyKpis(today) : null,
      members: can("members.view", "checkin.operate") ? await this.memberKpis(today) : null,
      stock: can("inventory.view") ? await this.stockKpis() : null,
      cash: can("cash.view", "cash.manage", "finance.close") ? await this.cashKpis(today) : null,
      fiscal: can("fiscal.manage") ? await this.fiscal.summary() : null,
      receivables: can("sales.credit") ? await this.receivables() : null,
      system: can("settings.manage") ? this.systemHealth() : null,
    };
  }

  private async receivables(): Promise<NonNullable<Dashboard["receivables"]>> {
    const owed = await this.settlement.creditSales();
    const overdue = owed.filter((s) => s.overdue);
    const sum = (rows: typeof owed) => rows.reduce((a, s) => a + s.outstanding, 0);
    return { total: sum(owed), count: owed.length, overdue: sum(overdue), overdueCount: overdue.length };
  }

  private async moneyKpis(today: string): Promise<NonNullable<Dashboard["money"]>> {
    const yesterday = addDays(today, -1);
    const monthStart = periodStart(today, "month");
    const sameDayLastMonth = addMonths(today, -1);
    const todayNet = await this.netBetween(today, today);
    const yesterdayNet = await this.netBetween(yesterday, yesterday);
    const mtd = await this.netBetween(monthStart, today);
    const lastMtd = await this.netBetween(periodStart(sameDayLastMonth, "month"), sameDayLastMonth);
    const facts = await this.facts(addDays(today, -13), today);
    const last14: { date: string; net: number; past: number }[] = [];
    for (let d = addDays(today, -13); d <= today; d = addDays(d, 1)) last14.push({ date: d, net: facts.get(d)?.totals.net ?? 0, past: facts.get(d)?.past.total ?? 0 });
    return {
      today: todayNet,
      yesterday: { net: yesterdayNet.net, saleCount: yesterdayNet.saleCount, past: yesterdayNet.past },
      monthToDate: { net: mtd.net, saleCount: mtd.saleCount, past: mtd.past },
      lastMonthToDate: { net: lastMtd.net, past: lastMtd.past },
      last14,
      byMethodToday: facts.get(today)?.payments ?? emptyByMethod(),
    };
  }

  private async memberKpis(today: string): Promise<NonNullable<Dashboard["members"]>> {
    const date = new Date(`${today}T00:00:00Z`);
    const activeMemberships = await this.prisma.membership.count({ where: { state: "active", startDate: { lte: date }, endDate: { gte: date } } });
    const pendingPayment = await this.prisma.membership.count({ where: { state: "pending_payment" } });
    const checkIns = await this.prisma.checkIn.groupBy({ by: ["allowed"], where: { businessDate: date }, _count: { _all: true } });
    const expiring = await this.expiring(today, 7, 1000);
    return {
      activeMemberships,
      pendingPayment,
      checkInsToday: checkIns.find((c) => c.allowed)?._count._all ?? 0,
      deniedToday: checkIns.find((c) => !c.allowed)?._count._all ?? 0,
      expiringWeek: expiring.length,
      expiringSoon: expiring.slice(0, 6),
    };
  }

  private async stockKpis(): Promise<NonNullable<Dashboard["stock"]>> {
    const items = await this.prisma.$queryRaw<{ id: string; name: string; sku: string; on_hand: number; reorder_level: number }[]>`
      SELECT id, name, sku, on_hand, reorder_level FROM products
      WHERE track_stock AND archived_at IS NULL AND on_hand <= reorder_level
      ORDER BY (on_hand - reorder_level), name`;
    return { lowCount: items.length, items: items.slice(0, 6).map((i) => ({ id: i.id, name: i.name, sku: i.sku, onHand: i.on_hand, reorderLevel: i.reorder_level })) };
  }

  private systemHealth(): NonNullable<Dashboard["system"]> {
    const file = this.env.BACKUP_STATUS_FILE;
    const warnings: string[] = [];
    if (!file) {
      if (this.env.NODE_ENV === "production") warnings.push("Automatic backups are not set up.");
      return { lastBackupAt: null, lastUsbCopyAt: null, warnings };
    }
    let s: { lastBackupAt?: string; lastUsbCopyAt?: string; error?: string | null; freeBytes?: number } = {};
    try {
      if (existsSync(file)) s = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      warnings.push("The backup status file can't be read.");
    }
    const hoursSince = (iso?: string) => (iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : Infinity);
    if (hoursSince(s.lastBackupAt) > 36) warnings.push(s.lastBackupAt ? "The last backup is more than a day old." : "No backup has run yet.");
    if (hoursSince(s.lastUsbCopyAt) > 8 * 24) warnings.push(s.lastUsbCopyAt ? "Backups haven't been copied to the USB drive for over a week." : "Backups have never been copied to the USB drive.");
    if (s.error) warnings.push(s.error);
    if (s.freeBytes !== undefined && s.freeBytes < 5 * 1024 ** 3) warnings.push(`The server disk is nearly full (${(s.freeBytes / 1024 ** 3).toFixed(1)} GB free).`);
    return { lastBackupAt: s.lastBackupAt ?? null, lastUsbCopyAt: s.lastUsbCopyAt ?? null, warnings: [...new Set(warnings)] };
  }

  private async cashKpis(today: string): Promise<NonNullable<Dashboard["cash"]>> {
    const openDrawers = await this.prisma.cashSession.count({ where: { closedAt: null } });
    const [r] = await this.prisma.$queryRaw<{ c: number }[]>`
      SELECT count(DISTINCT s.business_date)::int AS c FROM sales s
      WHERE s.business_date < ${today}::date AND NOT EXISTS (SELECT 1 FROM business_days b WHERE b.date = s.business_date)`;
    return { openDrawers, unclosedPastDays: r?.c ?? 0 };
  }
}
