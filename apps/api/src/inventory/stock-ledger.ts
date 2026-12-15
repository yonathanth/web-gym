import { BadRequestException, Injectable } from "@nestjs/common";
import type { AdjustmentReason, MovementType } from "@gym/shared";
import { requestContext } from "../common/request-context.js";
import { Prisma } from "../generated/prisma/client.js";

export type StockChange = {
  productId: string;
  type: MovementType;
  quantity: number;
  unitCost?: number;
  reason?: AdjustmentReason;
  note?: string | null;
  receiptId?: string;
  sourceId?: string;
};

export type StockState = { onHand: number; value: bigint };

export type AppliedChange = StockState & { unitCost: number; totalCost: bigint };

export function averageCost(state: StockState): number {
  return state.onHand > 0 ? Number((state.value + BigInt(state.onHand) / 2n) / BigInt(state.onHand)) : 0;
}

export function applyChange(state: StockState, quantity: number, inboundUnitCost?: number): AppliedChange {
  if (!Number.isInteger(quantity) || quantity === 0) throw new Error("Quantity must be a non-zero integer");
  if (quantity > 0) {
    const unitCost = inboundUnitCost ?? averageCost(state);
    const totalCost = BigInt(unitCost) * BigInt(quantity);
    return { onHand: state.onHand + quantity, value: state.value + totalCost, unitCost, totalCost };
  }
  const out = -quantity;
  if (out > state.onHand) throw new RangeError("insufficient");
  const totalCost = out === state.onHand ? state.value : (state.value * BigInt(out) + BigInt(state.onHand) / 2n) / BigInt(state.onHand);
  return { onHand: state.onHand - out, value: state.value - totalCost, unitCost: Number(totalCost / BigInt(out)), totalCost: -totalCost };
}

type LockedProduct = { id: string; name: string; unit: string; on_hand: number; stock_value: bigint; track_stock: boolean; archived_at: Date | null };

@Injectable()
export class StockLedger {
  async lock(tx: Prisma.TransactionClient, productIds: string[]): Promise<Map<string, LockedProduct>> {
    const ids = [...new Set(productIds)].sort();
    if (!ids.length) return new Map();
    const rows = await tx.$queryRaw<LockedProduct[]>`
      SELECT id, name, unit, on_hand, stock_value, track_stock, archived_at
      FROM products WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      ORDER BY id FOR UPDATE`;
    const map = new Map(rows.map((r) => [r.id, r]));
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length) throw new BadRequestException({ message: "One of the products no longer exists.", code: "unknown_product" });
    return map;
  }

  async apply(tx: Prisma.TransactionClient, changes: StockChange[], locked?: Map<string, LockedProduct>) {
    const products = locked ?? (await this.lock(tx, changes.map((c) => c.productId)));
    const actorId = requestContext().actorId ?? null;
    const results: { productId: string; movementId: string; applied: AppliedChange }[] = [];

    for (const change of changes) {
      const product = products.get(change.productId)!;
      if (!product.track_stock) {
        throw new BadRequestException({ message: `${product.name} doesn't track stock.`, code: "untracked_product" });
      }
      if (change.quantity > 0 && product.archived_at && change.type !== "sale_return") {
        throw new BadRequestException({ message: `${product.name} is archived. Restore it before adding stock.`, code: "archived_product" });
      }

      let applied: AppliedChange;
      try {
        applied = applyChange({ onHand: product.on_hand, value: product.stock_value }, change.quantity, change.unitCost);
      } catch (error) {
        if (error instanceof RangeError) {
          throw new BadRequestException({
            message: `Only ${product.on_hand} ${product.unit} of ${product.name} in stock.`,
            code: "insufficient_stock",
          });
        }
        throw error;
      }

      const movement = await tx.stockMovement.create({
        data: {
          productId: product.id,
          type: change.type,
          quantity: change.quantity,
          unitCost: applied.unitCost,
          totalCost: applied.totalCost,
          onHandAfter: applied.onHand,
          valueAfter: applied.value,
          reason: change.reason ?? null,
          note: change.note ?? null,
          receiptId: change.receiptId ?? null,
          sourceId: change.sourceId ?? null,
          actorId,
        },
        select: { id: true },
      });
      await tx.product.update({ where: { id: product.id }, data: { onHand: applied.onHand, stockValue: applied.value } });
      product.on_hand = applied.onHand;
      product.stock_value = applied.value;
      results.push({ productId: product.id, movementId: movement.id, applied });
    }
    return results;
  }
}
