import { z } from "zod";
import { allocate, type CartLinePricing, type SaleLineKind } from "./finance.js";
import { MAX_PRICE_SANTIM } from "./inventory.js";

export const PROMOTION_SCOPES = { all: "Everything", product: "Products", membership: "Memberships", day_pass: "Day passes" } as const;
export type PromotionScope = keyof typeof PROMOTION_SCOPES;
export type PromotionKind = "percent" | "amount";

export const couponCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, "Coupon codes use 3 to 30 letters, numbers and dashes");

export const promotionSchema = z
  .object({
    name: z.string().trim().min(2, "Enter a name").max(80),
    code: z.union([z.literal("").transform(() => null), z.null(), couponCodeSchema]).default(null),
    kind: z.enum(["percent", "amount"]),
    value: z.number().int().min(1, "Enter the discount").max(MAX_PRICE_SANTIM),
    scope: z.enum(["all", "product", "membership", "day_pass"]).default("all"),
    minSpend: z.number().int().min(0).max(MAX_PRICE_SANTIM).default(0),
    startsOn: z.iso.date("Use a valid date"),
    endsOn: z.iso.date("Use a valid date"),
    usageLimit: z.number().int().min(1).max(1_000_000).nullable().default(null),
  })
  .refine((p) => p.endsOn >= p.startsOn, { message: "The end must be on or after the start", path: ["endsOn"] })
  .refine((p) => p.kind !== "percent" || p.value <= 10_000, { message: "A percentage can't be more than 100", path: ["value"] });
export type PromotionInput = z.input<typeof promotionSchema>;

export type PromotionOffer = { id: string; name: string; code: string | null; kind: PromotionKind; value: number; scope: PromotionScope; minSpend: number };
export type PromotionStatus = "active" | "scheduled" | "ended" | "used_up" | "archived";
export type PromotionSummary = PromotionOffer & { startsOn: string; endsOn: string; usageLimit: number | null; used: number; status: PromotionStatus };

/** Extra discount per line, or null when the cart doesn't qualify. */
export function promotionShares(lines: (CartLinePricing & { kind: SaleLineKind })[], promotion: PromotionOffer): number[] | null {
  const weights = lines.map((l) => (promotion.scope === "all" || promotion.scope === l.kind ? Math.max(0, l.unitPrice * l.quantity - l.discount) : 0));
  const base = weights.reduce((a, b) => a + b, 0);
  if (base === 0 || base < promotion.minSpend) return null;
  const amount = promotion.kind === "percent" ? Math.floor((base * promotion.value) / 10_000) : Math.min(promotion.value, base);
  return amount > 0 ? allocate(amount, weights) : null;
}
