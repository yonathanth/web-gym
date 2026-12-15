import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import {
  businessToday,
  emptyByMethod,
  formatDrawerNumber,
  type cashMovementSchema,
  type closeDrawerSchema,
  type DrawerDetail,
  type DrawerSummary,
  type PaymentMethod,
} from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.types.js";
import { PostingLock } from "../finance/posting.js";
import { Prisma } from "../generated/prisma/client.js";
import { dbDate, isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";

type Tx = Prisma.TransactionClient;

const drawerInclude = {
  user: { select: { id: true, fullName: true } },
  closedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.CashSessionInclude;

type DrawerRow = Prisma.CashSessionGetPayload<{ include: typeof drawerInclude }>;

export type DrawerTotals = {
  cashSales: number;
  cashRefunds: number;
  payIns: number;
  payOuts: number;
  cashExpenses: number;
  saleCount: number;
  byMethod: Record<PaymentMethod, number>;
};

const emptyTotals = (): DrawerTotals => ({ cashSales: 0, cashRefunds: 0, payIns: 0, payOuts: 0, cashExpenses: 0, saleCount: 0, byMethod: emptyByMethod() });

export function expectedCash(openingFloat: number, t: DrawerTotals): number {
  return openingFloat + t.cashSales + t.cashRefunds + t.payIns - t.payOuts - t.cashExpenses;
}

@Injectable()
export class CashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly posting: PostingLock,
  ) {}

  async lockOpenFor(tx: Tx, userId: string): Promise<{ id: string; number: number } | null> {
    const rows = await tx.$queryRaw<{ id: string; number: number }[]>`
      SELECT id, number FROM cash_sessions WHERE user_id = ${userId}::uuid AND closed_at IS NULL FOR SHARE`;
    return rows[0] ?? null;
  }

  async lockOpenById(tx: Tx, id: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM cash_sessions WHERE id = ${id}::uuid AND closed_at IS NULL FOR SHARE`;
    return rows.length > 0;
  }

  async requireOpen(tx: Tx, userId: string) {
    const session = await this.lockOpenFor(tx, userId);
    if (!session) throw new BadRequestException({ message: "Open your cash drawer first.", code: "drawer_closed" });
    return session;
  }

  async totals(ids: string[], tx: Tx = this.prisma): Promise<Map<string, DrawerTotals>> {
    const map = new Map(ids.map((id) => [id, emptyTotals()]));
    if (!ids.length) return map;
    const where = { sessionId: { in: ids } };
    const salePayments = await tx.payment.groupBy({ by: ["sessionId", "method"], where: { ...where, saleId: { not: null } }, _sum: { amount: true } });
    const refundPayments = await tx.payment.groupBy({ by: ["sessionId", "method"], where: { ...where, refundId: { not: null } }, _sum: { amount: true } });
    const movements = await tx.cashMovement.groupBy({ by: ["sessionId", "type"], where, _sum: { amount: true } });
    const expenses = await tx.expense.groupBy({ by: ["sessionId"], where, _sum: { amount: true } });
    const sales = await tx.sale.groupBy({ by: ["sessionId"], where, _count: { _all: true } });
    for (const p of salePayments) {
      const t = map.get(p.sessionId!)!;
      const amount = p._sum.amount ?? 0;
      t.byMethod[p.method] += amount;
      if (p.method === "cash") t.cashSales += amount;
    }
    for (const p of refundPayments) {
      const t = map.get(p.sessionId!)!;
      const amount = p._sum.amount ?? 0;
      t.byMethod[p.method] += amount;
      if (p.method === "cash") t.cashRefunds += amount;
    }
    for (const m of movements) map.get(m.sessionId)![m.type === "pay_in" ? "payIns" : "payOuts"] += m._sum.amount ?? 0;
    for (const e of expenses) map.get(e.sessionId!)!.cashExpenses += e._sum.amount ?? 0;
    for (const s of sales) map.get(s.sessionId)!.saleCount = s._count._all;
    return map;
  }

  // Cashiers count their drawer blind: while it is open they don't see what the system expects.
  toSummary(row: DrawerRow, totals: DrawerTotals, showExpected: boolean): DrawerSummary {
    const open = row.closedAt === null;
    const blind = open && !showExpected;
    const t = blind ? { ...emptyTotals(), saleCount: totals.saleCount } : totals;
    return {
      blind,
      id: row.id,
      number: formatDrawerNumber(row.number),
      status: open ? "open" : "closed",
      user: row.user,
      businessDate: isoDate(row.businessDate),
      openedAt: row.openedAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
      closedBy: row.closedBy,
      forceClosed: row.forceClosed,
      openingFloat: row.openingFloat,
      cashSales: t.cashSales,
      cashRefunds: t.cashRefunds,
      payIns: t.payIns,
      payOuts: t.payOuts,
      cashExpenses: t.cashExpenses,
      expected: open ? (blind ? null : expectedCash(row.openingFloat, t)) : row.expectedCash,
      counted: row.countedCash,
      variance: row.variance,
      saleCount: t.saleCount,
      note: row.note,
    };
  }

  private canSeeExpected(auth: AuthContext) {
    return auth.user.permissionSet.has("cash.view") || auth.user.permissionSet.has("cash.manage");
  }

  async summaries(rows: DrawerRow[], auth: AuthContext | null): Promise<DrawerSummary[]> {
    const totals = await this.totals(rows.map((r) => r.id));
    return rows.map((r) => this.toSummary(r, totals.get(r.id)!, auth === null || this.canSeeExpected(auth)));
  }

  async mine(auth: AuthContext): Promise<DrawerSummary | null> {
    const row = await this.prisma.cashSession.findFirst({ where: { userId: auth.user.id, closedAt: null }, include: drawerInclude });
    if (!row) return null;
    return (await this.summaries([row], auth))[0]!;
  }

  async open(auth: AuthContext, openingFloat: number): Promise<DrawerSummary> {
    const today = businessToday();
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.posting.forPosting(tx, today);
        const row = await tx.cashSession.create({ data: { userId: auth.user.id, businessDate: dbDate(today), openingFloat } });
        await this.audit.record({ action: "drawer.open", entityType: "cash_session", entityId: row.id, after: { number: formatDrawerNumber(row.number), openingFloat } }, tx);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException({ message: "You already have an open drawer.", code: "drawer_open" });
      }
      throw error;
    }
    return (await this.mine(auth))!;
  }

  async close(id: string, input: z.output<typeof closeDrawerSchema>, auth: AuthContext, force: boolean): Promise<DrawerSummary> {
    await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string; user_id: string; opening_float: number; closed_at: Date | null; number: number }[]>`
        SELECT id, user_id, opening_float, closed_at, number FROM cash_sessions WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked) throw new NotFoundException({ message: "Drawer not found.", code: "not_found" });
      if (locked.closed_at) throw new ConflictException({ message: "This drawer is already closed.", code: "drawer_closed" });
      const own = locked.user_id === auth.user.id;
      if (!own && !force) throw new ForbiddenException({ message: "You can only close your own drawer.", code: "forbidden" });

      const totals = (await this.totals([id], tx)).get(id)!;
      const expected = expectedCash(locked.opening_float, totals);
      const variance = input.counted - expected;
      await tx.cashSession.update({
        where: { id },
        data: { closedAt: new Date(), closedById: auth.user.id, countedCash: input.counted, expectedCash: expected, variance, forceClosed: !own, note: input.note ?? null },
      });
      await this.audit.record(
        {
          action: own ? "drawer.close" : "drawer.force_close",
          entityType: "cash_session",
          entityId: id,
          after: { number: formatDrawerNumber(locked.number), counted: input.counted, expected, variance, note: input.note ?? null },
        },
        tx,
      );
    });
    const row = await this.prisma.cashSession.findUniqueOrThrow({ where: { id }, include: drawerInclude });
    return (await this.summaries([row], null))[0]!;
  }

  async movement(id: string, input: z.output<typeof cashMovementSchema>, auth: AuthContext): Promise<DrawerDetail> {
    const today = businessToday();
    await this.prisma.$transaction(async (tx) => {
      await this.posting.forPosting(tx, today);
      const [session] = await tx.$queryRaw<{ opening_float: number; number: number }[]>`
        SELECT opening_float, number FROM cash_sessions WHERE id = ${id}::uuid AND closed_at IS NULL FOR UPDATE`;
      if (!session) throw new BadRequestException({ message: "That drawer isn't open.", code: "drawer_closed" });
      if (input.type === "pay_out") {
        const expected = expectedCash(session.opening_float, (await this.totals([id], tx)).get(id)!);
        if (input.amount > expected) throw new BadRequestException({ message: "The drawer doesn't have that much cash.", code: "insufficient_cash" });
      }
      const row = await tx.cashMovement.create({ data: { sessionId: id, type: input.type, amount: input.amount, reason: input.reason, businessDate: dbDate(today), actorId: auth.user.id } });
      await this.audit.record({ action: `drawer.${input.type}`, entityType: "cash_session", entityId: id, after: { amount: input.amount, reason: input.reason, movementId: row.id } }, tx);
    });
    return this.detail(id, auth);
  }

  async list(query: { from?: string; to?: string; status?: "open" | "closed" }, auth: AuthContext): Promise<DrawerSummary[]> {
    const rows = await this.prisma.cashSession.findMany({
      where: {
        ...(query.from || query.to ? { businessDate: { ...(query.from ? { gte: dbDate(query.from) } : {}), ...(query.to ? { lte: dbDate(query.to) } : {}) } } : {}),
        ...(query.status ? { closedAt: query.status === "open" ? null : { not: null } } : {}),
      },
      include: drawerInclude,
      orderBy: { number: "desc" },
      take: 200,
    });
    return this.summaries(rows, auth);
  }

  async forDate(date: string): Promise<DrawerSummary[]> {
    const rows = await this.prisma.cashSession.findMany({ where: { businessDate: dbDate(date) }, include: drawerInclude, orderBy: { number: "asc" } });
    return this.summaries(rows, null);
  }

  async detail(id: string, auth: AuthContext): Promise<DrawerDetail> {
    const row = await this.prisma.cashSession.findUnique({ where: { id }, include: drawerInclude });
    if (!row) throw new NotFoundException({ message: "Drawer not found.", code: "not_found" });
    const mayView = auth.user.permissionSet.has("cash.view") || auth.user.permissionSet.has("cash.manage") || row.userId === auth.user.id;
    if (!mayView) throw new NotFoundException({ message: "Drawer not found.", code: "not_found" });
    const totals = (await this.totals([id])).get(id)!;
    const movements = await this.prisma.cashMovement.findMany({ where: { sessionId: id }, include: { actor: { select: { id: true, fullName: true } } }, orderBy: { createdAt: "asc" } });
    const showExpected = this.canSeeExpected(auth);
    return {
      ...this.toSummary(row, totals, showExpected),
      byMethod: row.closedAt || showExpected ? totals.byMethod : emptyByMethod(),
      movements: movements.map((m) => ({ id: m.id, type: m.type, amount: m.amount, reason: m.reason, at: m.createdAt.toISOString(), by: m.actor })),
    };
  }
}
