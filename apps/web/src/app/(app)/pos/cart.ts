import { priceCart, type PricedCart, type SaleLineInput } from "@gym/shared";
import { parseBirr } from "@/lib/money";

type Base = { key: string; name: string; unitPrice: number; taxRateBp: number; priceIncludesTax: boolean; quantity: number; discount: string };

export type CartLine =
  | (Base & { kind: "product"; productId: string; max: number | null })
  | (Base & { kind: "membership"; membershipId: string; owner: { id: string; fullName: string; memberNumber: string } })
  | (Base & { kind: "day_pass"; passProductId: string; holderName: string });

export const lineDiscount = (l: CartLine) => parseBirr(l.discount) ?? 0;

export function priceLines(lines: CartLine[], saleDiscount: number): PricedCart {
  return priceCart(
    lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity, discount: lineDiscount(l), taxRateBp: l.taxRateBp, priceIncludesTax: l.priceIncludesTax })),
    saleDiscount,
  );
}

export function toSaleLines(lines: CartLine[]): SaleLineInput[] {
  return lines.map((l) => {
    const discount = lineDiscount(l);
    if (l.kind === "product") return { kind: "product", productId: l.productId, quantity: l.quantity, discount };
    if (l.kind === "membership") return { kind: "membership", membershipId: l.membershipId, discount };
    return { kind: "day_pass", passProductId: l.passProductId, quantity: l.quantity, holderName: l.holderName.trim() || null, discount };
  });
}
