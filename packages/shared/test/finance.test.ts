import { describe, expect, it } from "vitest";
import { allocate, createSaleSchema, lineAmounts, priceCart, refundSettlement, refundShare } from "../src/finance.js";
import { promotionShares } from "../src/promotions.js";

describe("finance math", () => {
  it("splits VAT out of inclusive prices and adds it to exclusive ones", () => {
    expect(lineAmounts(11_500, 1500, true)).toEqual({ net: 10_000, excise: 0, tax: 1_500, total: 11_500 });
    expect(lineAmounts(10_000, 1500, false)).toEqual({ net: 10_000, excise: 0, tax: 1_500, total: 11_500 });
    expect(lineAmounts(0, 1500, true)).toEqual({ net: 0, excise: 0, tax: 0, total: 0 });
  });

  it("charges VAT on top of excise", () => {
    expect(lineAmounts(10_000, 1500, false, 1000)).toEqual({ net: 11_000, excise: 1_000, tax: 1_650, total: 12_650 });
    expect(lineAmounts(12_650, 1500, true, 1000)).toEqual({ net: 11_000, excise: 1_000, tax: 1_650, total: 12_650 });
  });

  it("clears debt before paying money back", () => {
    const settle = (received: number, withheld: number, outstanding: number, total: number) => refundSettlement({ charged: received + withheld + outstanding, received, withheld, outstanding }, total);
    expect(settle(100, 0, 0, 40)).toEqual({ fromDebt: 0, payBack: 40, withheld: 0 });
    expect(settle(30, 0, 70, 80)).toEqual({ fromDebt: 70, payBack: 10, withheld: 0 });
    expect(settle(112, 3, 0, 115)).toEqual({ fromDebt: 0, payBack: 112, withheld: 3 });
  });

  it("limits promotions to the lines and spend they cover", () => {
    const line = (kind: "product" | "membership", unitPrice: number) => ({ kind, unitPrice, quantity: 1, discount: 0, taxRateBp: 1500, priceIncludesTax: true });
    const promo = { id: "x", name: "x", code: null, kind: "percent" as const, value: 1000, scope: "membership" as const, minSpend: 5_000 };
    expect(promotionShares([line("product", 1_000), line("membership", 10_000)], promo)).toEqual([0, 1_000]);
    expect(promotionShares([line("membership", 4_000)], promo)).toBeNull();
    expect(promotionShares([line("product", 300), line("product", 700)], { ...promo, kind: "amount", value: 5_000, scope: "all", minSpend: 0 })).toEqual([300, 700]);
  });

  it("allocates a sale discount without losing a santim", () => {
    const shares = allocate(1_000, [3_333, 3_333, 3_334]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1_000);
    expect(allocate(7, [0, 0])).toEqual([0, 0]);
  });

  it("prices a cart with line and sale discounts", () => {
    const cart = priceCart(
      [
        { unitPrice: 2_300, quantity: 2, discount: 600, taxRateBp: 1500, priceIncludesTax: true },
        { unitPrice: 10_000, quantity: 1, discount: 0, taxRateBp: 0, priceIncludesTax: true },
      ],
      1_000,
    );
    expect(cart.subtotal).toBe(14_600);
    expect(cart.discount).toBe(1_600);
    expect(cart.total).toBe(13_000);
    expect(cart.lines.reduce((a, l) => a + l.net + l.tax, 0)).toBe(cart.total);
  });

  it("refunds a line in steps that add up exactly", () => {
    const line = { quantity: 3, net: 10_000, tax: 1_501 };
    const parts = [refundShare(line, 0, 1), refundShare(line, 1, 1), refundShare(line, 2, 1)];
    expect(parts.reduce((a, p) => a + p.net, 0)).toBe(10_000);
    expect(parts.reduce((a, p) => a + p.tax, 0)).toBe(1_501);
  });

  it("requires a reason for discounts and leaves the payment reference optional", () => {
    const base = { clientRef: "0191d8c4-7a8b-7c3d-9e0f-123456789abc", lines: [{ kind: "product", productId: "0191d8c4-7a8b-7c3d-9e0f-123456789abd", quantity: 1 }] };
    expect(createSaleSchema.safeParse({ ...base, discount: 100, payments: [] }).success).toBe(false);
    expect(createSaleSchema.safeParse({ ...base, payments: [{ method: "telebirr", amount: 100 }] }).success).toBe(true);
    expect(createSaleSchema.safeParse({ ...base, payments: [{ method: "telebirr", amount: 100, reference: "TB1234" }] }).success).toBe(true);
    expect(createSaleSchema.safeParse({ ...base, payments: [{ method: "cash", amount: 50 }, { method: "telebirr", amount: 50 }] }).success).toBe(true);
  });
});
