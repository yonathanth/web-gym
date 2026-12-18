import { describe, expect, it } from "vitest";
import { allocate, createSaleSchema, lineAmounts, priceCart, refundShare } from "../src/finance.js";

describe("finance math", () => {
  it("splits VAT out of inclusive prices and adds it to exclusive ones", () => {
    expect(lineAmounts(11_500, 1500, true)).toEqual({ net: 10_000, tax: 1_500, total: 11_500 });
    expect(lineAmounts(10_000, 1500, false)).toEqual({ net: 10_000, tax: 1_500, total: 11_500 });
    expect(lineAmounts(0, 1500, true)).toEqual({ net: 0, tax: 0, total: 0 });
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
