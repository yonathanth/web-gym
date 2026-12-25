import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import {
  businessToday,
  formatMemberNumber,
  formatMembershipNumber,
  formatRefundNumber,
  formatSaleNumber,
  formatSantim,
  priceCart,
  type createSaleSchema,
  type PaymentEntry,
  type refundSchema,
  type RefundDetail,
  type SaleDetail,
  type saleListQuerySchema,
  type SalePage,
  type SaleStatus,
  type SaleSummary,
  type voidSchema,
} from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { AuthService } from "../auth/auth.service.js";
import type { AuthContext } from "../auth/auth.types.js";
import { CashService, expectedCash } from "../cash/cash.service.js";
import { PostingLock } from "../finance/posting.js";
import { FiscalService, toFiscalInfo } from "../fiscal/fiscal.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { StockLedger } from "../inventory/stock-ledger.js";
import { DayPassesService, dayPassStatus } from "../members/day-passes.service.js";
import { MembershipsService } from "../members/memberships.service.js";
import { dbDate, isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { planRefund, type RefundableLine, type RefundPlan, type RefundRequest } from "./refund-plan.js";

type Tx = Prisma.TransactionClient;
type PaymentInput = { method: PaymentEntry["method"]; amount: number; reference?: string | null };

const person = { select: { id: true, fullName: true } } as const;

const saleInclude = {
  cashier: person,
  member: { select: { id: true, fullName: true, memberNumber: true } },
  lines: {
    orderBy: { lineNo: "asc" },
    include: { membership: { select: { id: true, number: true } }, passes: { orderBy: { createdAt: "asc" } }, refundLines: { select: { quantity: true, total: true } } },
  },
  payments: { where: { saleId: { not: null } }, orderBy: { createdAt: "asc" } },
  refunds: { orderBy: { createdAt: "asc" }, include: { createdBy: person, approvedBy: person, lines: true, payments: true, fiscal: true } },
  fiscal: { where: { kind: "invoice" } },
} satisfies Prisma.SaleInclude;

type SaleRow = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;

const listInclude = {
  cashier: person,
  member: { select: { id: true, fullName: true, memberNumber: true } },
  lines: { select: { quantity: true, refundLines: { select: { quantity: true } } } },
  payments: { select: { method: true } },
  refunds: { select: { kind: true, total: true } },
} satisfies Prisma.SaleInclude;

type SaleListRow = Prisma.SaleGetPayload<{ include: typeof listInclude }>;

function saleStatus(lines: { quantity: number; refundLines: { quantity: number }[] }[], refunds: { kind: string }[]): SaleStatus {
  if (refunds.some((r) => r.kind === "void")) return "voided";
  const refunded = lines.reduce((a, l) => a + l.refundLines.reduce((b, r) => b + r.quantity, 0), 0);
  if (refunded === 0) return "completed";
  return lines.every((l) => l.refundLines.reduce((b, r) => b + r.quantity, 0) >= l.quantity) ? "refunded" : "partially_refunded";
}

function toSummary(s: SaleListRow | SaleRow): SaleSummary {
  return {
    id: s.id,
    number: formatSaleNumber(s.number),
    at: s.createdAt.toISOString(),
    businessDate: isoDate(s.businessDate),
    cashier: s.cashier,
    customer: s.member ? { id: s.member.id, fullName: s.member.fullName, memberNumber: formatMemberNumber(s.member.memberNumber) } : null,
    itemCount: s.lines.reduce((a, l) => a + l.quantity, 0),
    discount: s.discount,
    tax: s.tax,
    total: s.total,
    refunded: s.refunds.reduce((a, r) => a + r.total, 0),
    status: saleStatus(s.lines, s.refunds),
    methods: [...new Set(s.payments.map((p) => p.method))],
  };
}

const paymentEntry = (p: { method: PaymentEntry["method"]; amount: number; reference: string | null }): PaymentEntry => ({ method: p.method, amount: Math.abs(p.amount), reference: p.reference });

async function toDetail(s: SaleRow): Promise<SaleDetail> {
  const descriptions = new Map(s.lines.map((l) => [l.id, l.description]));
  const refunds: RefundDetail[] = await Promise.all(s.refunds.map(async (r) => ({
    id: r.id,
    number: formatRefundNumber(r.number),
    kind: r.kind,
    at: r.createdAt.toISOString(),
    businessDate: isoDate(r.businessDate),
    reason: r.reason,
    total: r.total,
    tax: r.tax,
    by: r.createdBy,
    approvedBy: r.approvedBy,
    lines: r.lines.map((l) => ({ saleLineId: l.saleLineId, description: descriptions.get(l.saleLineId) ?? "", quantity: l.quantity, total: l.total, restocked: l.restocked })),
    payments: r.payments.map(paymentEntry),
    fiscal: await toFiscalInfo(r.fiscal),
  })));
  return {
    ...toSummary(s),
    subtotal: s.subtotal,
    discountReason: s.discountReason,
    note: s.note,
    cashTendered: s.cashTendered,
    change: s.change,
    sessionId: s.sessionId,
    lines: s.lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discount,
      taxRateBp: l.taxRateBp,
      priceIncludesTax: l.priceIncludesTax,
      net: l.net,
      tax: l.tax,
      total: l.total,
      refundedQuantity: l.refundLines.reduce((a, r) => a + r.quantity, 0),
      refundedAmount: l.refundLines.reduce((a, r) => a + r.total, 0),
      productId: l.productId,
      membership: l.membership ? { id: l.membership.id, number: formatMembershipNumber(l.membership.number) } : null,
      passes: l.passes.map((p) => ({ id: p.id, code: p.code, status: dayPassStatus(p) })),
    })),
    payments: s.payments.map(paymentEntry),
    refunds,
    fiscal: await toFiscalInfo(s.fiscal[0]),
  };
}

function assertPaymentsMatch(payments: PaymentInput[], total: number, what: string) {
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  if (paid !== total) {
    throw new BadRequestException({ message: `Payments add up to ${formatSantim(paid)} but the ${what} is ${formatSantim(total)}.`, code: "payment_mismatch" });
  }
}

// The app database user has no UPDATE on sales, so a row lock (FOR UPDATE) is not available here.
const SALE_LOCK_NAMESPACE = 7_310_003;

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly cash: CashService,
    private readonly posting: PostingLock,
    private readonly ledger: StockLedger,
    private readonly memberships: MembershipsService,
    private readonly dayPasses: DayPassesService,
    private readonly settings: SettingsService,
    private readonly fiscal: FiscalService,
  ) {}

  async detail(id: string, auth: AuthContext): Promise<SaleDetail> {
    const sale = await this.prisma.sale.findUnique({ where: { id }, include: saleInclude });
    if (!sale || (!auth.user.permissionSet.has("sales.view_all") && sale.cashierId !== auth.user.id)) throw new NotFoundException({ message: "Sale not found.", code: "not_found" });
    return toDetail(sale);
  }

  private async load(id: string): Promise<SaleDetail> {
    const sale = await this.prisma.sale.findUnique({ where: { id }, include: saleInclude });
    if (!sale) throw new NotFoundException({ message: "Sale not found.", code: "not_found" });
    return toDetail(sale);
  }

  async list(input: z.output<typeof saleListQuerySchema>, auth: AuthContext): Promise<SalePage> {
    const today = businessToday();
    const query = auth.user.permissionSet.has("sales.view_all") ? input : { ...input, cashierId: auth.user.id, from: today, to: today };
    const digits = query.search?.replace(/\D/g, "").slice(0, 9);
    const where: Prisma.SaleWhereInput = {
      ...(query.from || query.to ? { businessDate: { ...(query.from ? { gte: dbDate(query.from) } : {}), ...(query.to ? { lte: dbDate(query.to) } : {}) } } : {}),
      ...(query.cashierId ? { cashierId: query.cashierId } : {}),
      ...(query.memberId ? { memberId: query.memberId } : {}),
      ...(query.sessionId ? { sessionId: query.sessionId } : {}),
      ...(query.search ? (digits ? { number: Number(digits) } : { member: { fullName: { contains: query.search, mode: "insensitive" } } }) : {}),
      ...(query.cursor && /^\d+$/.test(query.cursor) ? { number: { lt: Number(query.cursor) } } : {}),
    };
    const rows = await this.prisma.sale.findMany({ where, include: listInclude, orderBy: { number: "desc" }, take: query.limit + 1 });
    const page = rows.slice(0, query.limit);
    return { entries: page.map(toSummary), nextCursor: rows.length > query.limit ? String(page.at(-1)!.number) : null };
  }

  async create(input: z.output<typeof createSaleSchema>, auth: AuthContext): Promise<SaleDetail> {
    const existing = await this.prisma.sale.findUnique({ where: { clientRef: input.clientRef }, select: { id: true, cashierId: true } });
    if (existing) return this.replay(existing, auth);

    const discounted = input.discount > 0 || input.lines.some((l) => l.discount > 0);
    if (discounted && !auth.user.permissionSet.has("sales.discount")) {
      throw new ForbiddenException({ message: "You aren't allowed to give discounts.", code: "forbidden" });
    }
    const cashPaid = input.payments.filter((p) => p.method === "cash").reduce((a, p) => a + p.amount, 0);
    if (input.cashTendered !== undefined && input.cashTendered < cashPaid) {
      throw new BadRequestException({ message: "Cash received is less than the cash payment.", code: "cash_short" });
    }

    const today = businessToday();
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        await this.posting.forPosting(tx, today);
        const session = await this.cash.requireOpen(tx, auth.user.id);
        const resolved = await this.resolveLines(tx, input.lines);
        const priced = priceCart(resolved, input.discount);
        if (priced.lines.some((l) => l.total < 0 || l.discount > l.gross)) {
          throw new BadRequestException({ message: "A discount is larger than the price.", code: "discount_too_large" });
        }
        assertPaymentsMatch(input.payments, priced.total, "total");

        const memberId = input.memberId ?? resolved.find((l) => l.ownerId)?.ownerId ?? null;
        if (input.memberId) {
          const member = await tx.member.findUnique({ where: { id: input.memberId }, select: { archivedAt: true } });
          if (!member || member.archivedAt) throw new BadRequestException({ message: "Pick an active member.", code: "unknown_member" });
        }

        const sale = await tx.sale.create({
          data: {
            clientRef: input.clientRef,
            businessDate: dbDate(today),
            cashierId: auth.user.id,
            sessionId: session.id,
            memberId,
            subtotal: priced.subtotal,
            discount: priced.discount,
            tax: priced.tax,
            total: priced.total,
            discountReason: discounted ? (input.discountReason ?? null) : null,
            note: input.note ?? null,
            cashTendered: cashPaid > 0 ? (input.cashTendered ?? cashPaid) : null,
            change: cashPaid > 0 ? (input.cashTendered ?? cashPaid) - cashPaid : null,
          },
        });

        for (const [index, line] of resolved.entries()) {
          const p = priced.lines[index]!;
          let costTotal = 0n;
          if (line.kind === "product" && line.trackStock) {
            const [applied] = await this.ledger.apply(tx, [{ productId: line.refId, type: "sale", quantity: -line.quantity, sourceId: sale.id }], line.locked);
            costTotal = -applied!.applied.totalCost;
          }
          const saleLine = await tx.saleLine.create({
            data: {
              saleId: sale.id,
              lineNo: index + 1,
              kind: line.kind,
              productId: line.kind === "product" ? line.refId : null,
              membershipId: line.kind === "membership" ? line.refId : null,
              passProductId: line.kind === "day_pass" ? line.refId : null,
              description: line.description,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              discount: p.discount,
              taxRateBp: line.taxRateBp,
              priceIncludesTax: line.priceIncludesTax,
              net: p.net,
              tax: p.tax,
              total: p.total,
              costTotal,
            },
          });
          if (line.kind === "membership") await this.memberships.activate(tx, line.refId, sale.id);
          if (line.kind === "day_pass") {
            for (let i = 0; i < line.quantity; i++) {
              await this.dayPasses.issue(tx, { productId: line.refId, saleId: sale.id, saleLineId: saleLine.id, holderName: line.holderName });
            }
          }
        }

        await tx.payment.createMany({
          data: input.payments.map((p) => ({ saleId: sale.id, method: p.method, amount: p.amount, reference: p.reference ?? null, sessionId: session.id, businessDate: dbDate(today) })),
        });
        await this.audit.record(
          {
            action: "sale.create",
            entityType: "sale",
            entityId: sale.id,
            after: {
              number: formatSaleNumber(sale.number),
              total: priced.total,
              discount: priced.discount,
              discountReason: sale.discountReason,
              lines: resolved.map((l, i) => ({ kind: l.kind, description: l.description, quantity: l.quantity, total: priced.lines[i]!.total })),
              payments: input.payments.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference ?? null })),
            },
          },
          tx,
        );
        await this.fiscal.enqueueSale(tx, sale.id);
        return sale.id;
      });
      return this.load(id);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const again = await this.prisma.sale.findUnique({ where: { clientRef: input.clientRef }, select: { id: true, cashierId: true } });
        if (again) return this.replay(again, auth);
        throw new ConflictException({ message: "One of these memberships was just paid in another sale.", code: "already_sold" });
      }
      throw error;
    }
  }

  private async replay(existing: { id: string; cashierId: string }, auth: AuthContext) {
    if (existing.cashierId !== auth.user.id) throw new ConflictException({ message: "This sale was already recorded.", code: "duplicate_sale" });
    return this.load(existing.id);
  }

  private async resolveLines(tx: Tx, lines: z.output<typeof createSaleSchema>["lines"]) {
    const productIds = lines.flatMap((l) => (l.kind === "product" ? [l.productId] : []));
    const membershipIds = lines.flatMap((l) => (l.kind === "membership" ? [l.membershipId] : []));
    const passIds = lines.flatMap((l) => (l.kind === "day_pass" ? [l.passProductId] : []));
    const locked = await this.ledger.lock(tx, productIds);
    const products = await tx.product.findMany({ where: { id: { in: productIds } } });
    const memberships = await tx.membership.findMany({ where: { id: { in: membershipIds } }, include: { plan: { select: { taxRateBp: true, priceIncludesTax: true } } } });
    const passes = await tx.passProduct.findMany({ where: { id: { in: passIds } } });

    return lines.map((l) => {
      const base = { quantity: 1, discount: l.discount, ownerId: null as string | null, holderName: null as string | null, trackStock: false, locked };
      if (l.kind === "product") {
        const p = products.find((x) => x.id === l.productId)!;
        if (p.archivedAt) throw new BadRequestException({ message: `${p.name} is no longer sold.`, code: "archived_product" });
        return { ...base, kind: "product" as const, refId: p.id, description: p.name, quantity: l.quantity, unitPrice: p.sellPrice, taxRateBp: p.taxRateBp, priceIncludesTax: p.priceIncludesTax, trackStock: p.trackStock };
      }
      if (l.kind === "membership") {
        const m = memberships.find((x) => x.id === l.membershipId);
        if (!m) throw new BadRequestException({ message: "That membership doesn't exist.", code: "unknown_membership" });
        if (m.state !== "pending_payment") throw new BadRequestException({ message: `${formatMembershipNumber(m.number)} isn't waiting for payment.`, code: "not_pending" });
        return {
          ...base,
          kind: "membership" as const,
          refId: m.id,
          description: `${m.planName} (${formatMembershipNumber(m.number)})`,
          unitPrice: m.price,
          taxRateBp: m.plan.taxRateBp,
          priceIncludesTax: m.plan.priceIncludesTax,
          ownerId: m.ownerId,
        };
      }
      const pass = passes.find((x) => x.id === l.passProductId);
      if (!pass || pass.archivedAt) throw new BadRequestException({ message: "That day pass isn't on sale.", code: "unknown_pass_product" });
      return { ...base, kind: "day_pass" as const, refId: pass.id, description: pass.name, quantity: l.quantity, unitPrice: pass.price, taxRateBp: pass.taxRateBp, priceIncludesTax: pass.priceIncludesTax, holderName: l.holderName ?? null };
    });
  }

  private async refundableLines(tx: Tx, saleId: string): Promise<RefundableLine[]> {
    const lines = await tx.saleLine.findMany({ where: { saleId }, include: { refundLines: { select: { quantity: true } } }, orderBy: { lineNo: "asc" } });
    return lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      description: l.description,
      quantity: l.quantity,
      net: l.net,
      tax: l.tax,
      costTotal: l.costTotal,
      productId: l.productId,
      membershipId: l.membershipId,
      refunded: l.refundLines.reduce((a, r) => a + r.quantity, 0),
    }));
  }

  async refund(saleId: string, input: z.output<typeof refundSchema>, auth: AuthContext): Promise<SaleDetail> {
    const sale = await this.prisma.sale.findUnique({ where: { id: saleId }, include: { refunds: { select: { kind: true } } } });
    if (!sale) throw new NotFoundException({ message: "Sale not found.", code: "not_found" });
    if (sale.refunds.some((r) => r.kind === "void")) throw new BadRequestException({ message: "This sale was voided.", code: "sale_voided" });
    const preview = planRefund(await this.refundableLines(this.prisma, saleId), input.lines);
    assertPaymentsMatch(input.payments, preview.total, "refund");
    const approver = await this.approval(preview.total, input.approval, auth);

    await this.execute({ saleId, kind: "refund", reason: input.reason, requests: input.lines, approver, auth, payments: () => input.payments, drawer: (tx) => this.cash.lockOpenFor(tx, auth.user.id) });
    return this.load(saleId);
  }

  async void(saleId: string, input: z.output<typeof voidSchema>, auth: AuthContext): Promise<SaleDetail> {
    const sale = await this.prisma.sale.findUnique({ where: { id: saleId }, include: { refunds: { select: { id: true } }, payments: { where: { saleId: { not: null } } }, lines: true } });
    if (!sale) throw new NotFoundException({ message: "Sale not found.", code: "not_found" });
    if (isoDate(sale.businessDate) !== businessToday()) throw new BadRequestException({ message: "Only today's sales can be voided. Use a refund instead.", code: "void_not_today" });
    if (sale.refunds.length) throw new BadRequestException({ message: "Part of this sale was already refunded. Refund the rest instead.", code: "already_refunded" });
    const approver = await this.approval(sale.total, input.approval, auth);
    const requests: RefundRequest[] = sale.lines.map((l) => ({ saleLineId: l.id, quantity: l.quantity, restock: true }));

    await this.execute({
      saleId,
      kind: "void",
      reason: input.reason,
      requests,
      approver,
      auth,
      payments: () => sale.payments.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference })),
      drawer: async (tx) => ((await this.cash.lockOpenById(tx, sale.sessionId)) ? { id: sale.sessionId } : this.cash.lockOpenFor(tx, auth.user.id)),
    });
    return this.load(saleId);
  }

  private async approval(total: number, input: z.output<typeof refundSchema>["approval"], auth: AuthContext) {
    const threshold = await this.settings.approvalThreshold();
    if (total <= threshold) return null;
    return this.auth.verifyApprover(input, auth.user.id, "sales.approve");
  }

  private async execute(o: {
    saleId: string;
    kind: "refund" | "void";
    reason: string;
    requests: RefundRequest[];
    approver: { id: string; fullName: string } | null;
    auth: AuthContext;
    payments: () => PaymentInput[];
    drawer: (tx: Tx) => Promise<{ id: string } | null>;
  }) {
    const today = businessToday();
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.posting.forPosting(tx, today);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SALE_LOCK_NAMESPACE}::int, hashtext(${o.saleId}))`;
        if (o.kind === "refund") {
          const voided = await tx.refund.count({ where: { saleId: o.saleId, kind: "void" } });
          if (voided) throw new BadRequestException({ message: "This sale was voided.", code: "sale_voided" });
        }
        const plan: RefundPlan = planRefund(await this.refundableLines(tx, o.saleId), o.requests);
        const payments = o.payments();
        assertPaymentsMatch(payments, plan.total, "refund");
        const threshold = await this.settings.approvalThreshold();
        if (plan.total > threshold && !o.approver) throw new ForbiddenException({ message: "This needs a second person to approve it.", code: "approval_required" });

        const drawer = await o.drawer(tx);
        const cashOut = payments.filter((p) => p.method === "cash").reduce((a, p) => a + p.amount, 0);
        if (cashOut > 0) {
          if (!drawer) throw new BadRequestException({ message: "Open your cash drawer to pay cash back.", code: "drawer_closed" });
          const [d] = await tx.$queryRaw<{ opening_float: number }[]>`SELECT opening_float FROM cash_sessions WHERE id = ${drawer.id}::uuid`;
          const available = expectedCash(d!.opening_float, (await this.cash.totals([drawer.id], tx)).get(drawer.id)!);
          if (cashOut > available) throw new BadRequestException({ message: `The drawer only has ${formatSantim(available)} in cash.`, code: "insufficient_cash" });
        }

        const refund = await tx.refund.create({
          data: {
            saleId: o.saleId,
            kind: o.kind,
            businessDate: dbDate(today),
            sessionId: drawer?.id ?? null,
            reason: o.reason,
            net: plan.net,
            tax: plan.tax,
            total: plan.total,
            costTotal: plan.costTotal,
            createdById: o.auth.user.id,
            approvedById: o.approver?.id ?? null,
          },
        });

        for (const l of plan.lines) {
          if (l.line.kind === "product" && l.restock) {
            const product = await tx.product.findUniqueOrThrow({ where: { id: l.line.productId! }, select: { trackStock: true } });
            if (product.trackStock) await this.ledger.apply(tx, [{ productId: l.line.productId!, type: "sale_return", quantity: l.quantity, unitCost: l.unitCost, sourceId: refund.id }]);
          }
          if (l.line.kind === "membership") await this.memberships.cancelForRefund(tx, l.line.membershipId!, refund.id, o.reason);
          if (l.line.kind === "day_pass") await this.dayPasses.voidForRefund(tx, l.line.id, l.quantity, refund.id);
          await tx.refundLine.create({
            data: { refundId: refund.id, saleLineId: l.line.id, quantity: l.quantity, net: l.net, tax: l.tax, total: l.total, costTotal: l.costTotal, restocked: l.restock },
          });
        }

        await tx.payment.createMany({
          data: payments.map((p) => ({
            refundId: refund.id,
            method: p.method,
            amount: -p.amount,
            reference: p.reference ?? null,
            sessionId: drawer?.id ?? null,
            businessDate: dbDate(today),
          })),
        });
        await this.fiscal.enqueueRefund(tx, refund.id);
        await this.audit.record(
          {
            action: o.kind === "void" ? "sale.void" : "sale.refund",
            entityType: "sale",
            entityId: o.saleId,
            after: {
              number: formatRefundNumber(refund.number),
              total: plan.total,
              reason: o.reason,
              lines: plan.lines.map((l) => ({ description: l.line.description, quantity: l.quantity, total: l.total, restocked: l.restock })),
              payments: payments.map((p) => ({ method: p.method, amount: p.amount })),
            },
            meta: o.approver ? { approvedBy: o.approver.id, approverName: o.approver.fullName } : undefined,
          },
          tx,
        );
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException({ message: "This sale was just voided by someone else.", code: "sale_voided" });
      }
      throw error;
    }
  }
}
