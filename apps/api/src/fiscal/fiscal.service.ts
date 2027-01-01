import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { formatDebitNoteNumber, formatRefundNumber, formatSaleNumber, formatSaleReceiptNumber, formatWithholdingNumber, MOR_INVOICE_URL, PAPER_PREFIX, type fiscalConfirmSchema, type fiscalLinkSchema, type FiscalEntry, type FiscalInfo, type fiscalListQuerySchema, type FiscalPage, type FiscalSummary } from "@gym/shared";
import { PinoLogger } from "nestjs-pino";
import QRCode from "qrcode";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { AuditService } from "../audit/audit.service.js";
import { ENV } from "../config/config.module.js";
import type { Env } from "../config/env.js";
import { Prisma, type FiscalDocument } from "../generated/prisma/client.js";
import { isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { FISCAL_PROVIDER, FiscalRejected, FiscalUnavailable, type FiscalBuyer, type FiscalLine, type FiscalPayload, type FiscalProvider, type FiscalResult } from "./fiscal.provider.js";

type Tx = Prisma.TransactionClient;

const TICK_MS = 2_000;
const BATCH = 20;
const SUBMIT_TIMEOUT_MS = 30_000;
const RRN_CHECK_MS = 30_000;
const RRN_GIVE_UP_MS = 7 * 86_400_000;
const LOCK_MS = 120_000;
const BACKOFF_SECONDS = [15, 30, 60, 120, 300, 900];

const later = (ms: number) => new Date(Date.now() + ms);
const backoff = (attempts: number) => later(BACKOFF_SECONDS[Math.min(Math.max(attempts, 1), BACKOFF_SECONDS.length) - 1]! * 1000);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Unknown error").slice(0, 300);

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The provider did not answer in time.")), SUBMIT_TIMEOUT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

const saleSelect = {
  id: true,
  number: true,
  createdAt: true,
  dueDate: true,
  member: { select: { fullName: true } },
  company: true,
  lines: {
    orderBy: { lineNo: "asc" },
    include: { product: { select: { sku: true } }, membership: { select: { planId: true } } },
  },
} satisfies Prisma.SaleSelect;

type SaleRow = Prisma.SaleGetPayload<{ select: typeof saleSelect }>;

function itemCode(l: SaleRow["lines"][number]): string {
  if (l.product) return l.product.sku;
  if (l.membership) return `PLAN-${l.membership.planId}`;
  return `PASS-${l.passProductId}`;
}

const describe = (l: SaleRow["lines"][number]) => ({ lineNo: l.lineNo, code: itemCode(l), name: l.description, kind: l.kind, taxRateBp: l.taxRateBp, exciseRateBp: l.exciseRateBp, hsCode: l.hsCode });

function buyerOf(sale: SaleRow): FiscalBuyer | null {
  if (sale.company) {
    const { name, tin, vatNumber, phone, email, region, city, address } = sale.company;
    return { type: "company", name, tin, vatNumber, phone, email, region, city, address };
  }
  return sale.member ? { type: "person", name: sale.member.fullName } : null;
}

type Links = { refundId?: string; debitNoteId?: string; receiptId?: string; withholdingId?: string };

@Injectable()
export class FiscalService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
    @Inject(ENV) private readonly env: Env,
    @Inject(FISCAL_PROVIDER) private readonly provider: FiscalProvider | null,
  ) {
    this.logger.setContext(FiscalService.name);
  }

  onApplicationBootstrap() {
    if (!this.provider || this.provider.manual || this.env.NODE_ENV === "test") return;
    this.timer = setInterval(() => {
      this.processDue().catch((err: unknown) => this.logger.error({ err }, "Fiscal queue run failed"));
    }, TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async enqueueSale(tx: Tx, saleId: string): Promise<void> {
    if (!this.provider) return;
    const sale = await tx.sale.findUniqueOrThrow({
      where: { id: saleId },
      select: { ...saleSelect, tax: true, total: true, payments: { select: { method: true, amount: true } } },
    });
    await this.enqueue(tx, {
      kind: "invoice",
      reference: formatSaleNumber(sale.number),
      saleId,
      needsRrn: sale.payments.length > 0,
      payload: {
        at: sale.createdAt.toISOString(),
        buyer: buyerOf(sale),
        lines: sale.lines.map((l): FiscalLine => ({ ...describe(l), quantity: l.quantity, net: l.net, excise: l.excise, tax: l.tax, total: l.total })),
        net: sale.total - sale.tax,
        tax: sale.tax,
        total: sale.total,
        payments: sale.payments,
        reason: null,
        dueDate: sale.dueDate ? isoDate(sale.dueDate) : null,
        withholding: null,
      },
    });
  }

  async enqueueRefund(tx: Tx, refundId: string): Promise<void> {
    if (!this.provider) return;
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: { lines: true, payments: { select: { method: true, amount: true } }, sale: { select: saleSelect } },
    });
    if (!(await this.hasInvoice(tx, refund.saleId))) return;
    const lines = new Map(refund.sale.lines.map((l) => [l.id, l]));
    await this.enqueue(tx, {
      kind: refund.kind === "void" ? "cancellation" : "credit_note",
      reference: formatRefundNumber(refund.number),
      saleId: refund.saleId,
      refundId,
      payload: {
        at: refund.createdAt.toISOString(),
        buyer: buyerOf(refund.sale),
        lines: refund.lines.map((r): FiscalLine => ({ ...describe(lines.get(r.saleLineId)!), quantity: r.quantity, net: r.net, excise: 0, tax: r.tax, total: r.total })),
        net: refund.net,
        tax: refund.tax,
        total: refund.total,
        payments: refund.payments.map((p) => ({ method: p.method, amount: -p.amount })),
        reason: refund.reason,
        dueDate: null,
        withholding: null,
      },
    });
  }

  // Sales made before fiscal receipts were switched on have no invoice to refer to.
  private async hasInvoice(tx: Tx, saleId: string) {
    const invoice = await tx.fiscalDocument.findFirst({ where: { saleId, kind: "invoice" }, select: { provider: true } });
    return !!this.provider && invoice?.provider === this.provider.name;
  }

  async enqueueDebitNote(tx: Tx, debitNoteId: string): Promise<void> {
    const note = await tx.debitNote.findUniqueOrThrow({ where: { id: debitNoteId }, include: { lines: true, payments: { select: { method: true, amount: true } }, sale: { select: saleSelect } } });
    if (!(await this.hasInvoice(tx, note.saleId))) return;
    const lines = new Map(note.sale.lines.map((l) => [l.id, l]));
    await this.enqueue(tx, {
      kind: "debit_note",
      reference: formatDebitNoteNumber(note.number),
      saleId: note.saleId,
      debitNoteId,
      payload: {
        at: note.createdAt.toISOString(),
        buyer: buyerOf(note.sale),
        lines: note.lines.map((d): FiscalLine => ({ ...describe(lines.get(d.saleLineId)!), quantity: d.quantity, net: d.net, excise: 0, tax: d.tax, total: d.total })),
        net: note.net,
        tax: note.tax,
        total: note.total,
        payments: note.payments,
        reason: note.reason,
        dueDate: null,
        withholding: null,
      },
    });
  }

  async enqueueReceipt(tx: Tx, receiptId: string): Promise<void> {
    const receipt = await tx.saleReceipt.findUniqueOrThrow({ where: { id: receiptId }, include: { payments: { select: { method: true, amount: true } }, sale: { select: saleSelect } } });
    if (!(await this.hasInvoice(tx, receipt.saleId))) return;
    await this.enqueue(tx, {
      kind: "receipt",
      reference: formatSaleReceiptNumber(receipt.number),
      saleId: receipt.saleId,
      receiptId,
      needsRrn: true,
      payload: { at: receipt.createdAt.toISOString(), buyer: buyerOf(receipt.sale), lines: [], net: 0, tax: 0, total: receipt.total, payments: receipt.payments, reason: null, dueDate: null, withholding: null },
    });
  }

  async enqueueWithholding(tx: Tx, saleId: string): Promise<void> {
    if (!(await this.hasInvoice(tx, saleId))) return;
    const w = await tx.withholding.findUniqueOrThrow({ where: { saleId }, include: { sale: { select: saleSelect } } });
    await this.enqueue(tx, {
      kind: "withholding",
      reference: formatWithholdingNumber(w.number),
      saleId,
      withholdingId: w.id,
      payload: { at: w.createdAt.toISOString(), buyer: buyerOf(w.sale), lines: [], net: 0, tax: 0, total: w.amount, payments: [], reason: null, dueDate: null, withholding: { base: w.base, rateBp: w.rateBp, amount: w.amount } },
    });
  }

  private async enqueue(tx: Tx, doc: { kind: FiscalDocument["kind"]; reference: string; saleId: string; needsRrn?: boolean; payload: FiscalPayload } & Links) {
    await tx.fiscalDocument.create({
      data: { ...doc, needsRrn: !!doc.needsRrn && !this.provider!.manual, payload: doc.payload as Prisma.InputJsonValue, total: doc.payload.total, provider: this.provider!.name, test: this.provider!.test },
    });
  }

  async processDue(): Promise<void> {
    if (!this.provider || this.provider.manual || this.running) return;
    this.running = true;
    try {
      const provider = this.provider.name;
      const stuck = await this.prisma.fiscalDocument.findMany({ where: { provider, state: "sending", lockedUntil: { lt: new Date() } }, orderBy: { createdAt: "asc" }, take: BATCH });
      for (const doc of stuck) await this.resolveUnknown(doc, doc.lastError ?? "Sending was interrupted.");

      const due = await this.prisma.fiscalDocument.findMany({
        where: {
          provider,
          state: "pending",
          nextAttemptAt: { lte: new Date() },
          OR: [{ kind: "invoice" }, { sale: { fiscal: { some: { kind: "invoice", state: "issued" } } } }],
        },
        orderBy: { createdAt: "asc" },
        take: BATCH,
      });
      for (const doc of due) await this.send(doc);
      await this.collectRrns();
    } finally {
      this.running = false;
    }
  }

  private async collectRrns() {
    const waiting = await this.prisma.fiscalDocument.findMany({
      where: { provider: this.provider!.name, state: "issued", needsRrn: true, rrn: null, nextAttemptAt: { lte: new Date() }, issuedAt: { gt: later(-RRN_GIVE_UP_MS) } },
      orderBy: { nextAttemptAt: "asc" },
      take: BATCH,
    });
    for (const doc of waiting) {
      const found = await withTimeout(this.provider!.find(doc.reference)).catch(() => null);
      const rrn = found && typeof found === "object" ? found.rrn : null;
      await this.prisma.fiscalDocument.updateMany({ where: { id: doc.id, rrn: null }, data: rrn ? { rrn } : { nextAttemptAt: later(RRN_CHECK_MS) } });
    }
  }

  private async send(doc: FiscalDocument) {
    const claimed = await this.prisma.fiscalDocument.updateMany({ where: { id: doc.id, state: "pending" }, data: { state: "sending", lockedUntil: later(LOCK_MS), attempts: { increment: 1 } } });
    if (!claimed.count) return;
    const attempts = doc.attempts + 1;
    try {
      const invoice = doc.kind === "invoice" ? null : await this.prisma.fiscalDocument.findFirstOrThrow({ where: { saleId: doc.saleId, kind: "invoice" } });
      const result = await withTimeout(
        this.provider!.submit({
          kind: doc.kind,
          reference: doc.reference,
          payload: doc.payload as unknown as FiscalPayload,
          original: invoice ? { irn: invoice.irn!, externalId: invoice.externalId } : null,
        }),
      );
      await this.issue(doc, result);
    } catch (error) {
      if (error instanceof FiscalUnavailable) return void (await this.release(doc.id, { state: "pending", nextAttemptAt: backoff(attempts), lastError: messageOf(error) }));
      if (error instanceof FiscalRejected) return this.settle(doc, "failed", messageOf(error));
      await this.resolveUnknown({ ...doc, attempts }, messageOf(error));
    }
  }

  // The provider may or may not have registered it, so it is never sent again until that is known.
  private async resolveUnknown(doc: FiscalDocument, reason: string) {
    let found: Awaited<ReturnType<FiscalProvider["find"]>>;
    try {
      found = await withTimeout(this.provider!.find(doc.reference));
    } catch {
      await this.prisma.fiscalDocument.updateMany({ where: { id: doc.id, state: "sending" }, data: { lockedUntil: later(60_000), lastError: reason } });
      return;
    }
    if (found === "unsupported") return this.settle(doc, "unconfirmed", reason);
    if (found === "not_found") return void (await this.release(doc.id, { state: "pending", nextAttemptAt: backoff(doc.attempts), lastError: reason }));
    await this.issue(doc, found);
  }

  private release(id: string, data: Prisma.FiscalDocumentUpdateManyMutationInput) {
    return this.prisma.fiscalDocument.updateMany({ where: { id, state: "sending" }, data: { ...data, lockedUntil: null } });
  }

  private async issue(doc: FiscalDocument, result: FiscalResult) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.fiscalDocument.updateMany({
        where: { id: doc.id, state: "sending" },
        data: { ...result, state: "issued", issuedAt: new Date(), nextAttemptAt: later(RRN_CHECK_MS), lockedUntil: null, lastError: null },
      });
      if (count) await this.audit.record({ action: "fiscal.issued", entityType: "fiscal_document", entityId: doc.id, actorId: null, after: { kind: doc.kind, reference: doc.reference, irn: result.irn, test: doc.test } }, tx);
    });
  }

  private async settle(doc: FiscalDocument, state: "failed" | "unconfirmed", reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.fiscalDocument.updateMany({ where: { id: doc.id, state: "sending" }, data: { state, lockedUntil: null, lastError: reason } });
      if (count) await this.audit.record({ action: `fiscal.${state}`, entityType: "fiscal_document", entityId: doc.id, actorId: null, after: { kind: doc.kind, reference: doc.reference, reason } }, tx);
    });
  }

  async retry(id: string, notRegistered: boolean): Promise<FiscalEntry> {
    const doc = await this.find(id);
    this.assertCurrentProvider(doc);
    if (this.provider?.manual) throw new BadRequestException({ message: "Link the invoice by hand instead.", code: "not_retryable" });
    if (doc.state !== "failed" && doc.state !== "unconfirmed" && doc.state !== "pending") throw new BadRequestException({ message: "There is nothing to send again.", code: "not_retryable" });
    if (doc.state === "unconfirmed" && !notRegistered) {
      throw new BadRequestException({ message: "Check with the provider first: this may already be registered.", code: "check_first" });
    }
    await this.change(doc, "fiscal.retry", { state: "pending", nextAttemptAt: new Date() }, { from: doc.state, notRegistered });
    return this.entry(id);
  }

  async confirm(id: string, input: z.output<typeof fiscalConfirmSchema>): Promise<FiscalEntry> {
    const doc = await this.find(id);
    if (doc.state !== "unconfirmed") throw new BadRequestException({ message: "Only an unconfirmed document can be marked as registered.", code: "not_unconfirmed" });
    await this.change(doc, "fiscal.confirm", { ...input, state: "issued", issuedAt: new Date(), lastError: null }, input);
    return this.entry(id);
  }

  async link(id: string, input: z.output<typeof fiscalLinkSchema>, auth: AuthContext): Promise<FiscalEntry> {
    const doc = await this.findLinkable(id, auth);
    if (input.paper) return this.linkPaper(doc, input);
    if (input.total !== null && input.total !== doc.total) {
      throw new BadRequestException({ message: `That invoice is for ETB ${(input.total / 100).toFixed(2)}, but this is ETB ${(doc.total / 100).toFixed(2)}.`, code: "total_mismatch" });
    }
    const link = { externalId: input.invoiceNumber, irn: input.irn, qr: input.qr };
    const same = await this.prisma.fiscalDocument.findFirst({
      where: { provider: doc.provider, kind: doc.kind, id: { not: id }, OR: [{ externalId: link.externalId }, ...(link.irn ? [{ irn: link.irn }] : []), ...(link.qr ? [{ qr: link.qr }] : [])] },
      select: { reference: true },
    });
    if (same) throw new ConflictException({ message: `That SantimPay invoice is already linked to ${same.reference}.`, code: "already_linked" });
    try {
      await this.change(doc, "fiscal.link", { ...link, state: "issued", issuedAt: new Date() }, { ...link, previous: doc.externalId });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ConflictException({ message: "That SantimPay invoice was just linked to another sale.", code: "already_linked" });
      throw e;
    }
    return this.entry(id);
  }

  private async linkPaper(doc: FiscalDocument, { invoiceNumber, shared }: { invoiceNumber: string; shared: boolean }): Promise<FiscalEntry> {
    if (!shared) {
      const same = await this.prisma.fiscalDocument.findFirst({ where: { provider: doc.provider, kind: doc.kind, id: { not: doc.id }, externalId: invoiceNumber }, select: { reference: true } });
      const past = same || doc.kind !== "invoice" ? null : await this.prisma.pastInvoice.findFirst({ where: { number: invoiceNumber.slice(PAPER_PREFIX.length) }, select: { member: { select: { fullName: true } } } });
      const where = same?.reference ?? (past && `${past.member.fullName}'s past payment`);
      if (where) throw new ConflictException({ message: `Page ${invoiceNumber} is already used for ${where}.`, code: "page_used" });
    }
    const link = { externalId: invoiceNumber, irn: null, qr: null };
    await this.change(doc, "fiscal.link", { ...link, state: "issued", issuedAt: new Date() }, { ...link, shared, previous: doc.externalId });
    return this.entry(doc.id);
  }

  async unlink(id: string, auth: AuthContext): Promise<FiscalEntry> {
    const doc = await this.findLinkable(id, auth);
    if (doc.state !== "issued") throw new BadRequestException({ message: "No invoice is linked.", code: "not_linked" });
    await this.change(doc, "fiscal.unlink", { state: "pending", externalId: null, irn: null, qr: null, issuedAt: null }, { previous: doc.externalId });
    return this.entry(id);
  }

  private async findLinkable(id: string, auth: AuthContext) {
    const { sale, ...doc } = await this.prisma.fiscalDocument.findUniqueOrThrow({ where: { id }, include: { sale: { select: { cashierId: true } } } }).catch(() => {
      throw new NotFoundException({ message: "Fiscal document not found.", code: "not_found" });
    });
    if (!auth.user.permissionSet.has("fiscal.manage")) {
      if (sale.cashierId !== auth.user.id) throw new NotFoundException({ message: "Fiscal document not found.", code: "not_found" });
      if (doc.state === "issued") throw new ForbiddenException({ message: "Ask a manager to change a linked invoice.", code: "already_linked" });
    }
    if (doc.provider !== "manual") throw new BadRequestException({ message: "This one isn't linked by hand.", code: "not_manual" });
    return doc;
  }

  private async change(doc: FiscalDocument, action: string, data: Prisma.FiscalDocumentUpdateManyMutationInput, detail: object) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.fiscalDocument.updateMany({ where: { id: doc.id, state: doc.state }, data });
      if (!count) throw new ConflictException({ message: "This was just updated. Refresh and check again.", code: "stale" });
      await this.audit.record({ action, entityType: "fiscal_document", entityId: doc.id, after: { kind: doc.kind, reference: doc.reference, ...detail } }, tx);
    });
  }

  private assertCurrentProvider(doc: FiscalDocument) {
    if (doc.provider !== this.provider?.name) throw new BadRequestException({ message: "This was created for a provider that is no longer connected.", code: "other_provider" });
  }

  private async find(id: string): Promise<FiscalDocument> {
    const doc = await this.prisma.fiscalDocument.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException({ message: "Fiscal document not found.", code: "not_found" });
    return doc;
  }

  async list(q: z.output<typeof fiscalListQuerySchema>): Promise<FiscalPage> {
    const states = { attention: ["failed", "unconfirmed"], waiting: ["pending", "sending"], issued: ["issued"], all: undefined }[q.filter] as FiscalDocument["state"][] | undefined;
    const rows = await this.prisma.fiscalDocument.findMany({
      where: { ...this.ownOnly(), ...(states ? { state: { in: states } } : {}), ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
      include: { sale: { select: { number: true } } },
      orderBy: { id: "desc" },
      take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit);
    return { entries: page.map(toEntry), nextCursor: rows.length > q.limit ? page.at(-1)!.id : null };
  }

  // Receipts left over from the simulator have nothing to link.
  private ownOnly() {
    return this.provider?.manual ? { provider: this.provider.name } : {};
  }

  private async entry(id: string): Promise<FiscalEntry> {
    return toEntry(await this.prisma.fiscalDocument.findUniqueOrThrow({ where: { id }, include: { sale: { select: { number: true } } } }));
  }

  async summary(): Promise<FiscalSummary> {
    const groups = await this.prisma.fiscalDocument.groupBy({ by: ["state"], where: this.ownOnly(), _count: { _all: true }, _min: { createdAt: true } });
    const count = (...states: FiscalDocument["state"][]) => groups.filter((g) => states.includes(g.state)).reduce((a, g) => a + g._count._all, 0);
    const oldest = groups.flatMap((g) => ((g.state === "pending" || g.state === "sending") && g._min.createdAt ? [g._min.createdAt.getTime()] : []));
    return {
      provider: this.provider?.name ?? null,
      manual: this.provider?.manual ?? false,
      test: this.provider?.test ?? false,
      waiting: count("pending", "sending"),
      attention: count("failed", "unconfirmed"),
      oldestWaitingAt: oldest.length ? new Date(Math.min(...oldest)).toISOString() : null,
    };
  }
}

const linkInfo = (d: FiscalDocument) => ({
  manual: d.provider === "manual",
  invoiceNumber: d.provider === "manual" ? d.externalId : null,
  verifyUrl: d.qr?.startsWith(MOR_INVOICE_URL) ? d.qr : null,
});

type EntryRow = FiscalDocument & { sale: { number: number } };

function toEntry(d: EntryRow): FiscalEntry {
  return {
    id: d.id,
    kind: d.kind,
    state: d.state,
    reference: d.reference,
    test: d.test,
    ...linkInfo(d),
    customer: (d.payload as unknown as FiscalPayload).buyer?.name ?? null,
    sale: { id: d.saleId, number: formatSaleNumber(d.sale.number) },
    total: d.total,
    attempts: d.attempts,
    lastError: d.lastError,
    irn: d.irn,
    rrn: d.rrn,
    createdAt: d.createdAt.toISOString(),
    nextAttemptAt: d.state === "pending" ? d.nextAttemptAt.toISOString() : null,
    issuedAt: d.issuedAt?.toISOString() ?? null,
  };
}

export async function toFiscalInfo(d: FiscalDocument | null | undefined): Promise<FiscalInfo | null> {
  if (!d) return null;
  return {
    id: d.id,
    state: d.state,
    test: d.test,
    ...linkInfo(d),
    irn: d.irn,
    rrn: d.rrn,
    rrnPending: d.state === "issued" && d.needsRrn && !d.rrn,
    qrDataUrl: d.qr ? await QRCode.toDataURL(d.qr, { errorCorrectionLevel: "M", margin: 1, width: 240 }) : null,
    issuedAt: d.issuedAt?.toISOString() ?? null,
  };
}
