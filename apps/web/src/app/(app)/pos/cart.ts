import { priceCart, promotionShares, type PricedCart, type PromotionOffer, type SaleLineInput } from "@gym/shared";
import { parseBirr } from "@/lib/money";

type Base = { key: string; name: string; unitPrice: number; taxRateBp: number; exciseRateBp?: number; priceIncludesTax: boolean; quantity: number; discount: string };

export type CartLine =
  | (Base & { kind: "product"; productId: string; max: number | null })
  | (Base & { kind: "membership"; membershipId: string; owner: { id: string; fullName: string; memberNumber: string } })
  | (Base & { kind: "day_pass"; passProductId: string; holderName: string });

export const lineDiscount = (l: CartLine) => parseBirr(l.discount) ?? 0;

export type AppliedPromotion = { offer: PromotionOffer; amount: number };

/** Prices the cart with the one offer that saves the customer the most. */
export function priceLines(lines: CartLine[], saleDiscount: number, offers: PromotionOffer[]): PricedCart & { promotion: AppliedPromotion | null } {
  const plain = lines.map((l) => ({ ...l, discount: lineDiscount(l) }));
  let best: (AppliedPromotion & { shares: number[] }) | null = null;
  for (const offer of offers) {
    const shares = promotionShares(plain, offer);
    const amount = shares?.reduce((a, b) => a + b, 0) ?? 0;
    if (shares && amount > (best?.amount ?? 0)) best = { offer, amount, shares };
  }
  const priced = priceCart(best ? plain.map((l, i) => ({ ...l, discount: l.discount + best!.shares[i]! })) : plain, saleDiscount);
  return { ...priced, promotion: best && { offer: best.offer, amount: best.amount } };
}

export function toSaleLines(lines: CartLine[]): SaleLineInput[] {
  return lines.map((l) => {
    const discount = lineDiscount(l);
    if (l.kind === "product") return { kind: "product", productId: l.productId, quantity: l.quantity, discount };
    if (l.kind === "membership") return { kind: "membership", membershipId: l.membershipId, discount };
    return { kind: "day_pass", passProductId: l.passProductId, quantity: l.quantity, holderName: l.holderName.trim() || null, discount };
  });
}
