import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  ADJUSTMENT_REASONS,
  formatReceiptNumber,
  type adjustmentSchema,
  type AdjustmentReason,
  type InventorySummary,
  type MovementEntry,
  type MovementPage,
  type movementQuerySchema,
  type ReceiptDetail,
  type ReceiptSummary,
  type receiptSchema,
  type stockCountSchema,
} from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { requestContext } from "../common/request-context.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { averageCost, StockLedger } from "./stock-ledger.js";

const movementInclude = {
  product: { select: { id: true, name: true, sku: true, unit: true } },
  receipt: { select: { id: true, number: true } },
  actor: { select: { id: true, fullName: true } },
} satisfies Prisma.StockMovementInclude;

type MovementRow = Prisma.StockMovementGetPayload<{ include: typeof movementInclude }>;

function toMovement(m: MovementRow): MovementEntry {
  return {
    id: m.id,
    at: m.createdAt.toISOString(),
    type: m.type,
    product: m.product,
    quantity: m.quantity,
    unitCost: m.unitCost,
    totalCost: Number(m.totalCost),
    onHandAfter: m.onHandAfter,
    valueAfter: Number(m.valueAfter),
    reason: (m.reason as AdjustmentReason | null) ?? null,
    note: m.note,
    receipt: m.receipt ? { id: m.receipt.id, number: formatReceiptNumber(m.receipt.number) } : null,
    actor: m.actor,
  };
}

const receiptInclude = {
  supplier: { select: { id: true, name: true } },
  receivedBy: { select: { id: true, fullName: true } },
  movements: { include: { product: { select: { name: true, sku: true, unit: true } } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.StockReceiptInclude;

type ReceiptRow = Prisma.StockReceiptGetPayload<{ include: typeof receiptInclude }>;

function toReceiptSummary(r: ReceiptRow): ReceiptSummary {
  return {
    id: r.id,
    number: formatReceiptNumber(r.number),
    supplier: r.supplier,
    reference: r.reference,
    note: r.note,
    lineCount: r.movements.length,
    totalCost: Number(r.totalCost),
    receivedAt: r.receivedAt.toISOString(),
    receivedBy: r.receivedBy,
  };
}

function toReceiptDetail(r: ReceiptRow): ReceiptDetail {
  return {
    ...toReceiptSummary(r),
    lines: r.movements.map((m) => ({
      productId: m.productId,
      name: m.product.name,
      sku: m.product.sku,
      unit: m.product.unit,
      quantity: m.quantity,
      unitCost: m.unitCost,
      totalCost: Number(m.totalCost),
    })),
  };
}

function dayRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(`${from}T00:00:00`) } : {}),
    ...(to ? { lt: new Date(new Date(`${to}T00:00:00`).getTime() + 86_400_000) } : {}),
  };
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedger,
    private readonly audit: AuditService,
  ) {}

  async summary(): Promise<InventorySummary> {
    const [totals, low] = await Promise.all([
      this.prisma.product.aggregate({ where: { archivedAt: null, trackStock: true }, _sum: { stockValue: true, onHand: true }, _count: true }),
      this.prisma.$queryRaw<{ low: bigint; out: bigint }[]>`
        SELECT COUNT(*) FILTER (WHERE on_hand > 0 AND on_hand <= reorder_level) AS low,
               COUNT(*) FILTER (WHERE on_hand = 0) AS out
        FROM products WHERE archived_at IS NULL AND track_stock`,
    ]);
    return {
      productCount: totals._count,
      stockValue: Number(totals._sum.stockValue ?? 0n),
      unitsOnHand: totals._sum.onHand ?? 0,
      lowStock: Number(low[0]?.low ?? 0n),
      outOfStock: Number(low[0]?.out ?? 0n),
    };
  }

  async movements(query: z.output<typeof movementQuerySchema>): Promise<MovementPage> {
    const rows = await this.prisma.stockMovement.findMany({
      where: {
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
        ...(dayRange(query.from, query.to) ? { createdAt: dayRange(query.from, query.to) } : {}),
      },
      include: movementInclude,
      orderBy: { id: "desc" },
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    return { entries: page.map(toMovement), nextCursor: rows.length > query.limit ? page[page.length - 1]!.id : null };
  }

  async receipts(): Promise<ReceiptSummary[]> {
    const rows = await this.prisma.stockReceipt.findMany({ include: receiptInclude, orderBy: { number: "desc" }, take: 200 });
    return rows.map(toReceiptSummary);
  }

  async receipt(id: string): Promise<ReceiptDetail> {
    const row = await this.prisma.stockReceipt.findUnique({ where: { id }, include: receiptInclude });
    if (!row) throw new NotFoundException({ message: "Receipt not found.", code: "not_found" });
    return toReceiptDetail(row);
  }

  async receive(input: z.output<typeof receiptSchema>): Promise<ReceiptDetail> {
    if (input.supplierId) {
      const supplier = await this.prisma.supplier.findUnique({ where: { id: input.supplierId } });
      if (!supplier || supplier.archivedAt) throw new BadRequestException({ message: "Pick an active supplier.", code: "unknown_supplier" });
    }
    const totalCost = input.lines.reduce((sum, l) => sum + BigInt(l.quantity) * BigInt(l.unitCost), 0n);

    const id = await this.prisma.$transaction(async (tx) => {
      const locked = await this.ledger.lock(tx, input.lines.map((l) => l.productId));
      const receipt = await tx.stockReceipt.create({
        data: { supplierId: input.supplierId ?? null, reference: input.reference ?? null, note: input.note ?? null, totalCost, receivedById: requestContext().actorId ?? null },
      });
      await this.ledger.apply(
        tx,
        input.lines.map((l) => ({ productId: l.productId, type: "receipt" as const, quantity: l.quantity, unitCost: l.unitCost, receiptId: receipt.id })),
        locked,
      );
      await this.audit.record(
        {
          action: "inventory.receive",
          entityType: "stock_receipt",
          entityId: receipt.id,
          after: { number: formatReceiptNumber(receipt.number), supplierId: input.supplierId ?? null, reference: input.reference ?? null, totalCost: Number(totalCost), lines: input.lines },
        },
        tx,
      );
      return receipt.id;
    });
    return this.receipt(id);
  }

  async adjust(input: z.output<typeof adjustmentSchema>): Promise<MovementEntry> {
    const quantity = input.direction === "in" ? input.quantity : -input.quantity;
    const movementId = await this.prisma.$transaction(async (tx) => {
      const [result] = await this.ledger.apply(tx, [
        { productId: input.productId, type: "adjustment", quantity, unitCost: input.direction === "in" ? input.unitCost : undefined, reason: input.reason, note: input.note },
      ]);
      await this.audit.record(
        {
          action: "inventory.adjust",
          entityType: "product",
          entityId: input.productId,
          after: { quantity, reason: input.reason, reasonLabel: ADJUSTMENT_REASONS[input.reason].label, note: input.note ?? null, costImpact: Number(result!.applied.totalCost) },
        },
        tx,
      );
      return result!.movementId;
    });
    const row = await this.prisma.stockMovement.findUniqueOrThrow({ where: { id: movementId }, include: movementInclude });
    return toMovement(row);
  }

  async count(input: z.output<typeof stockCountSchema>): Promise<{ adjusted: number; unchanged: number; valueChange: number }> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await this.ledger.lock(tx, input.lines.map((l) => l.productId));
      const changes = input.lines
        .map((l) => {
          const product = locked.get(l.productId)!;
          const diff = l.counted - product.on_hand;
          return { line: l, product, diff };
        })
        .filter((c) => c.diff !== 0);

      const results = await this.ledger.apply(
        tx,
        changes.map((c) => ({
          productId: c.line.productId,
          type: "count" as const,
          quantity: c.diff,
          unitCost: c.diff > 0 ? averageCost({ onHand: c.product.on_hand, value: c.product.stock_value }) : undefined,
          reason: "count_correction" as const,
          note: input.note,
        })),
        locked,
      );
      const valueChange = results.reduce((sum, r) => sum + Number(r.applied.totalCost), 0);
      await this.audit.record(
        {
          action: "inventory.count",
          entityType: "stock_count",
          after: { counted: input.lines.length, adjusted: changes.length, valueChange, differences: changes.map((c) => ({ productId: c.line.productId, name: c.product.name, difference: c.diff })) },
          meta: input.note ? { note: input.note } : undefined,
        },
        tx,
      );
      return { adjusted: changes.length, unchanged: input.lines.length - changes.length, valueChange };
    });
  }
}
