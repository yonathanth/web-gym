import { stockStatus, type ProductSummary } from "@gym/shared";
import { ConflictException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { averageCost } from "../inventory/stock-ledger.js";

export const productInclude = { category: { select: { id: true, name: true } } } satisfies Prisma.ProductInclude;
export type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

export function toProductSummary(p: ProductRow): ProductSummary {
  return {
    id: p.id,
    sku: p.sku,
    barcode: p.barcode,
    name: p.name,
    category: p.category,
    unit: p.unit,
    sellPrice: p.sellPrice,
    taxRateBp: p.taxRateBp,
    exciseRateBp: p.exciseRateBp,
    hsCode: p.hsCode,
    priceIncludesTax: p.priceIncludesTax,
    trackStock: p.trackStock,
    reorderLevel: p.reorderLevel,
    onHand: p.onHand,
    avgCost: averageCost({ onHand: p.onHand, value: p.stockValue }),
    stockValue: Number(p.stockValue),
    stockStatus: stockStatus(p),
    archived: p.archivedAt !== null,
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function rethrowUnique(error: unknown, messages: Record<string, string>): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const target = JSON.stringify(error.meta ?? {});
    const field = Object.keys(messages).find((f) => target.includes(f));
    throw new ConflictException({ message: field ? messages[field] : "That value is already in use.", code: "duplicate" });
  }
  throw error;
}
