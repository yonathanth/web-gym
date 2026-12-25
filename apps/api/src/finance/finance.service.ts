import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { addDays, businessToday, daysBetween, emptyByMethod, type DayListEntry, type DaySummary } from "@gym/shared";
import { AuditService } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.types.js";
import { CashService } from "../cash/cash.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { dbDate, isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { PostingLock } from "./posting.js";

type Tx = Prisma.TransactionClient;

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cash: CashService,
    private readonly posting: PostingLock,
  ) {}

  async day(date: string, tx: Tx = this.prisma): Promise<DaySummary> {
    const businessDate = dbDate(date);
    const closed = await tx.businessDay.findUnique({ where: { date: businessDate }, include: { closedBy: { select: { id: true, fullName: true } } } });
    const sales = await tx.sale.aggregate({ where: { businessDate }, _count: { _all: true }, _sum: { subtotal: true, discount: true, tax: true, total: true } });
    const refunds = await tx.refund.aggregate({ where: { businessDate }, _count: { _all: true }, _sum: { tax: true, total: true } });
    const debits = await tx.debitNote.aggregate({ where: { businessDate }, _count: { _all: true }, _sum: { tax: true, total: true } });
    const withholdings = await tx.withholding.aggregate({ where: { businessDate }, _sum: { amount: true } });
    const withheldBack = await tx.refund.aggregate({ where: { businessDate }, _sum: { withheld: true } });
    const creditChange = await this.creditChange(date, tx);
    const payments = await tx.payment.groupBy({ by: ["method"], where: { businessDate }, _sum: { amount: true } });
    const expenses = await tx.expense.groupBy({ by: ["method"], where: { businessDate }, _sum: { amount: true }, _count: { _all: true } });
    const saleCost = await tx.saleLine.aggregate({ where: { sale: { businessDate } }, _sum: { costTotal: true } });
    const refundCost = await tx.refundLine.aggregate({ where: { refund: { businessDate } }, _sum: { costTotal: true } });
    const drawers = await this.cash.forDate(date);
    const openDrawers = await tx.cashSession.count({ where: { closedAt: null, businessDate: { lte: businessDate } } });

    const byMethod = emptyByMethod();
    for (const p of payments) byMethod[p.method] = p._sum.amount ?? 0;
    const expenseByMethod = emptyByMethod();
    for (const e of expenses) expenseByMethod[e.method] = e._sum.amount ?? 0;
    const salesTotal = sales._sum.total ?? 0;
    const refundTotal = refunds._sum.total ?? 0;
    const debitTotal = debits._sum.total ?? 0;

    return {
      date,
      closed: closed ? { at: closed.closedAt.toISOString(), by: closed.closedBy, note: closed.note } : null,
      sales: { count: sales._count._all, subtotal: sales._sum.subtotal ?? 0, discount: sales._sum.discount ?? 0, tax: sales._sum.tax ?? 0, total: salesTotal },
      refunds: { count: refunds._count._all, tax: refunds._sum.tax ?? 0, total: refundTotal },
      debitNotes: { count: debits._count._all, tax: debits._sum.tax ?? 0, total: debitTotal },
      withheld: (withholdings._sum.amount ?? 0) - (withheldBack._sum.withheld ?? 0),
      creditChange,
      netSales: salesTotal + debitTotal - refundTotal,
      netTax: (sales._sum.tax ?? 0) + (debits._sum.tax ?? 0) - (refunds._sum.tax ?? 0),
      payments: byMethod,
      expenses: { count: expenses.reduce((a, e) => a + e._count._all, 0), total: expenses.reduce((a, e) => a + (e._sum.amount ?? 0), 0), byMethod: expenseByMethod },
      drawers,
      openDrawers,
      cashVariance: drawers.reduce((a, d) => a + (d.variance ?? 0), 0),
      costOfGoods: Number((saleCost._sum.costTotal ?? 0n) - (refundCost._sum.costTotal ?? 0n)),
    };
  }

  // How much more (or less) customers owe after this day, counted on credit sales only.
  private async creditChange(date: string, tx: Tx): Promise<number> {
    const [row] = await tx.$queryRaw<{ change: bigint }[]>`
      SELECT (
        (SELECT coalesce(sum(total), 0) FROM sales WHERE credit AND business_date = ${date}::date)
        + (SELECT coalesce(sum(d.total), 0) FROM debit_notes d JOIN sales s ON s.id = d.sale_id WHERE s.credit AND d.business_date = ${date}::date)
        - (SELECT coalesce(sum(r.total - r.withheld), 0) FROM refunds r JOIN sales s ON s.id = r.sale_id WHERE s.credit AND r.business_date = ${date}::date)
        - (SELECT coalesce(sum(w.amount), 0) FROM withholdings w JOIN sales s ON s.id = w.sale_id WHERE s.credit AND w.business_date = ${date}::date)
        - (SELECT coalesce(sum(p.amount), 0) FROM payments p LEFT JOIN refunds r ON r.id = p.refund_id JOIN sales s ON s.id = coalesce(p.sale_id, r.sale_id) WHERE s.credit AND p.business_date = ${date}::date)
      )::bigint AS change`;
    return Number(row?.change ?? 0);
  }

  async days(from?: string, to?: string): Promise<DayListEntry[]> {
    const end = to ?? businessToday();
    const start = from ?? addDays(end, -29);
    if (start > end || daysBetween(start, end) > 366) throw new BadRequestException({ message: "Pick a range of up to a year.", code: "bad_range" });
    const range = { gte: dbDate(start), lte: dbDate(end) };
    const [closed, sales, refunds, debits, receipts, expenses, drawers] = await Promise.all([
      this.prisma.businessDay.findMany({ where: { date: range }, select: { date: true, closedAt: true } }),
      this.prisma.sale.groupBy({ by: ["businessDate"], where: { businessDate: range }, _sum: { total: true }, _count: { _all: true } }),
      this.prisma.refund.groupBy({ by: ["businessDate"], where: { businessDate: range }, _sum: { total: true } }),
      this.prisma.debitNote.groupBy({ by: ["businessDate"], where: { businessDate: range }, _sum: { total: true } }),
      this.prisma.saleReceipt.groupBy({ by: ["businessDate"], where: { businessDate: range } }),
      this.prisma.expense.groupBy({ by: ["businessDate"], where: { businessDate: range } }),
      this.prisma.cashSession.groupBy({ by: ["businessDate"], where: { businessDate: range } }),
    ]);
    const busy = new Set([...sales, ...refunds, ...debits, ...receipts, ...expenses, ...drawers].map((x) => isoDate(x.businessDate)));
    const entries: DayListEntry[] = [];
    for (let d = end; d >= start; d = addDays(d, -1)) {
      const c = closed.find((x) => isoDate(x.date) === d);
      const s = sales.find((x) => isoDate(x.businessDate) === d);
      const r = refunds.find((x) => isoDate(x.businessDate) === d);
      const x = debits.find((y) => isoDate(y.businessDate) === d);
      entries.push({ date: d, closed: !!c, closedAt: c?.closedAt.toISOString() ?? null, netSales: (s?._sum.total ?? 0) + (x?._sum.total ?? 0) - (r?._sum.total ?? 0), saleCount: s?._count._all ?? 0, active: busy.has(d) || !!c });
    }
    return entries;
  }

  async close(date: string, note: string | null, auth: AuthContext): Promise<DaySummary> {
    if (date > businessToday()) throw new BadRequestException({ message: "You can't close a day that hasn't happened yet.", code: "future_date" });
    await this.prisma.$transaction(async (tx) => {
      await this.posting.forClosing(tx);
      await this.posting.assertOpen(tx, date).catch(() => {
        throw new ConflictException({ message: `${date} is already closed.`, code: "day_closed" });
      });
      const open = await tx.cashSession.findMany({ where: { closedAt: null, businessDate: { lte: dbDate(date) } }, include: { user: { select: { fullName: true } } } });
      if (open.length) {
        throw new BadRequestException({ message: `Close every drawer first. Still open: ${open.map((s) => s.user.fullName).join(", ")}.`, code: "drawers_open" });
      }
      const summary = await this.day(date, tx);
      await tx.businessDay.create({ data: { date: dbDate(date), closedById: auth.user.id, note, summary: JSON.parse(JSON.stringify({ ...summary, closed: null })) } });
      await this.audit.record(
        { action: "day.close", entityType: "business_day", entityId: date, after: { netSales: summary.netSales, netTax: summary.netTax, payments: summary.payments, expenses: summary.expenses.total, cashVariance: summary.cashVariance, note } },
        tx,
      );
    });
    return this.day(date);
  }
}
