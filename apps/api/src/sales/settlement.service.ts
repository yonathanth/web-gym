import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  businessToday,
  formatDebitNoteNumber,
  formatSaleNumber,
  formatSaleReceiptNumber,
  formatSantim,
  formatWithholdingNumber,
  lineAmounts,
  withheldAmount,
  type CreditSaleEntry,
  type debitNoteSchema,
  type salePaymentSchema,
} from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.types.js";
import { CashService } from "../cash/cash.service.js";
import { PostingLock } from "../finance/posting.js";
import { FiscalService } from "../fiscal/fiscal.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { dbDate, isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { assertPaymentsMatch, balanceOf, balanceSelect, lockSale, type PaymentInput } from "./balance.js";

type Tx = Prisma.TransactionClient;

const isDuplicate = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

@Injectable()
export class SettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cash: CashService,
    private readonly posting: PostingLock,
    private readonly fiscal: FiscalService,
  ) {}

  private async drawerFor(tx: Tx, payments: PaymentInput[], auth: AuthContext) {
    const drawer = await this.cash.lockOpenFor(tx, auth.user.id);
    if (!drawer && payments.some((p) => p.method === "cash")) throw new BadRequestException({ message: "Open your cash drawer to take cash.", code: "drawer_closed" });
    return drawer;
  }

  private async lockedSale(tx: Tx, saleId: string) {
    await lockSale(tx, saleId);
    const sale = await tx.sale.findUnique({ where: { id: saleId }, select: { ...balanceSelect, number: true, credit: true, companyId: true } });
    if (!sale) throw new NotFoundException({ message: "Sale not found.", code: "not_found" });
    if (sale.refunds.some((r) => r.kind === "void")) throw new BadRequestException({ message: "This sale was voided.", code: "sale_voided" });
    return sale;
  }

  async withhold(tx: Tx, saleId: string, base: number, rateBp: number, auth: AuthContext): Promise<number> {
    const amount = withheldAmount(base, rateBp);
    if (amount <= 0) throw new BadRequestException({ message: "There is nothing to withhold tax from.", code: "nothing_to_withhold" });
    const row = await tx.withholding.create({ data: { saleId, businessDate: dbDate(businessToday()), rateBp, base, amount, createdById: auth.user.id } });
    await this.audit.record({ action: "sale.withholding", entityType: "sale", entityId: saleId, after: { number: formatWithholdingNumber(row.number), rateBp, base, amount } }, tx);
    return amount;
  }

  async pay(saleId: string, input: z.output<typeof salePaymentSchema>, auth: AuthContext): Promise<void> {
    if (await this.prisma.saleReceipt.findFirst({ where: { clientRef: input.clientRef, saleId } })) return;
    const today = businessToday();
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.posting.forPosting(tx, today);
        const sale = await this.lockedSale(tx, saleId);
        const { outstanding } = balanceOf(sale);
        if (!sale.credit) throw new BadRequestException({ message: "This sale wasn't made on credit.", code: "not_credit" });
        if (outstanding <= 0) throw new BadRequestException({ message: "Nothing is owed on this sale.", code: "nothing_owed" });

        let withheld = 0;
        if (input.withholdingRateBp) {
          if (!sale.companyId) throw new BadRequestException({ message: "Only a company can withhold tax.", code: "company_required" });
          if (sale.withholding) throw new BadRequestException({ message: "Withheld tax is already recorded on this sale.", code: "already_withheld" });
          const net = sale.total - sale.tax + sale.debitNotes.reduce((a, d) => a + d.total - d.tax, 0) - sale.refunds.reduce((a, r) => a + r.total - r.tax, 0);
          withheld = await this.withhold(tx, saleId, net, input.withholdingRateBp, auth);
        }
        const total = input.payments.reduce((a, p) => a + p.amount, 0);
        if (total + withheld > outstanding) {
          throw new BadRequestException({ message: `Only ${formatSantim(outstanding - withheld)} is owed.`, code: "overpaid" });
        }

        if (total > 0) {
          const drawer = await this.drawerFor(tx, input.payments, auth);
          const receipt = await tx.saleReceipt.create({ data: { clientRef: input.clientRef, saleId, businessDate: dbDate(today), sessionId: drawer?.id ?? null, total, createdById: auth.user.id } });
          await tx.payment.createMany({
            data: input.payments.map((p) => ({ saleId, receiptId: receipt.id, method: p.method, amount: p.amount, reference: p.reference ?? null, sessionId: drawer?.id ?? null, businessDate: dbDate(today) })),
          });
          await this.audit.record({ action: "sale.payment", entityType: "sale", entityId: saleId, after: { number: formatSaleReceiptNumber(receipt.number), sale: formatSaleNumber(sale.number), total, payments: input.payments } }, tx);
          await this.fiscal.enqueueReceipt(tx, receipt.id);
        }
        if (withheld) await this.fiscal.enqueueWithholding(tx, saleId);
      });
    } catch (error) {
      if (!isDuplicate(error) || !(await this.prisma.saleReceipt.findFirst({ where: { clientRef: input.clientRef, saleId } }))) throw error;
    }
  }

  async debit(saleId: string, input: z.output<typeof debitNoteSchema>, auth: AuthContext): Promise<void> {
    if (await this.prisma.debitNote.findFirst({ where: { clientRef: input.clientRef, saleId } })) return;
    const today = businessToday();
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.posting.forPosting(tx, today);
        const sale = await this.lockedSale(tx, saleId);
        const saleLines = await tx.saleLine.findMany({ where: { saleId }, include: { _count: { select: { refundLines: true } } } });
        const lines = input.lines.map((l) => {
          const line = saleLines.find((x) => x.id === l.saleLineId);
          if (!line) throw new BadRequestException({ message: "That item isn't on this sale.", code: "unknown_line" });
          if (line._count.refundLines) throw new BadRequestException({ message: `${line.description} was already refunded, so it can't be charged more.`, code: "already_refunded" });
          if (l.quantity > line.quantity) throw new BadRequestException({ message: `Only ${line.quantity} of ${line.description} were sold.`, code: "too_many" });
          const { net, tax, total } = lineAmounts(l.quantity * l.unitAmount, line.taxRateBp, line.priceIncludesTax, line.exciseRateBp);
          return { ...l, net, tax, total };
        });
        const sum = (k: "net" | "tax" | "total") => lines.reduce((a, l) => a + l[k], 0);
        const total = sum("total");
        assertPaymentsMatch(input.payments, sale.credit ? 0 : total, sale.credit ? "payment due now" : "extra charge");

        const drawer = await this.drawerFor(tx, input.payments, auth);
        const note = await tx.debitNote.create({
          data: {
            clientRef: input.clientRef,
            saleId,
            businessDate: dbDate(today),
            sessionId: drawer?.id ?? null,
            reason: input.reason,
            net: sum("net"),
            tax: sum("tax"),
            total,
            createdById: auth.user.id,
            lines: { create: lines },
          },
        });
        await tx.payment.createMany({
          data: input.payments.map((p) => ({ saleId, debitNoteId: note.id, method: p.method, amount: p.amount, reference: p.reference ?? null, sessionId: drawer?.id ?? null, businessDate: dbDate(today) })),
        });
        await this.audit.record({ action: "sale.debit_note", entityType: "sale", entityId: saleId, after: { number: formatDebitNoteNumber(note.number), sale: formatSaleNumber(sale.number), total, reason: input.reason, payments: input.payments } }, tx);
        await this.fiscal.enqueueDebitNote(tx, note.id);
      });
    } catch (error) {
      if (!isDuplicate(error) || !(await this.prisma.debitNote.findFirst({ where: { clientRef: input.clientRef, saleId } }))) throw error;
    }
  }

  async creditSales(): Promise<CreditSaleEntry[]> {
    const today = businessToday();
    const rows = await this.prisma.$queryRaw<{ id: string; number: number; business_date: Date; due_date: Date; customer: string; phone: string | null; total: number; outstanding: number }[]>`
      SELECT * FROM (
        SELECT s.id, s.number, s.business_date, s.due_date, coalesce(c.name, m.full_name) AS customer, coalesce(c.phone, m.phone) AS phone, s.total,
          (s.total + coalesce(d.total, 0) - coalesce(r.total, 0) - coalesce(p.amount, 0) - coalesce(rp.amount, 0) - coalesce(w.amount, 0) + coalesce(r.withheld, 0))::int AS outstanding
        FROM sales s
        LEFT JOIN companies c ON c.id = s.company_id
        LEFT JOIN members m ON m.id = s.member_id
        LEFT JOIN withholdings w ON w.sale_id = s.id
        LEFT JOIN LATERAL (SELECT sum(total) AS total FROM debit_notes WHERE sale_id = s.id) d ON true
        LEFT JOIN LATERAL (SELECT sum(total) AS total, sum(withheld) AS withheld FROM refunds WHERE sale_id = s.id) r ON true
        LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM payments WHERE sale_id = s.id) p ON true
        LEFT JOIN LATERAL (SELECT sum(x.amount) AS amount FROM payments x JOIN refunds f ON f.id = x.refund_id WHERE f.sale_id = s.id) rp ON true
        WHERE s.credit
      ) owed WHERE outstanding > 0 ORDER BY due_date, number`;
    return rows.map((r) => ({
      id: r.id,
      number: formatSaleNumber(r.number),
      date: isoDate(r.business_date),
      dueDate: isoDate(r.due_date),
      overdue: isoDate(r.due_date) < today,
      customer: r.customer,
      phone: r.phone,
      total: r.total,
      outstanding: r.outstanding,
    }));
  }
}
