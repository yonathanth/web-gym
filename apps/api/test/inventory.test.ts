import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyChange, averageCost } from "../src/inventory/stock-ledger.js";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole } from "./helpers.js";

const PASSWORD = "Strong-Stock-Pass-55";

describe("weighted average costing", () => {
  it("averages receipts and costs issues at the running average", () => {
    let s = { onHand: 0, value: 0n };
    s = applyChange(s, 10, 10_000);
    s = applyChange(s, 10, 20_000);
    expect(averageCost(s)).toBe(15_000);
    const out = applyChange(s, -5);
    expect(out.totalCost).toBe(-75_000n);
    expect(out).toMatchObject({ onHand: 15, value: 225_000n });
  });

  it("empties value exactly when stock reaches zero, without rounding drift", () => {
    let s = { onHand: 0, value: 0n };
    s = applyChange(s, 3, 1_000);
    s = applyChange(s, 1, 1_001);
    for (let i = 0; i < 3; i++) s = applyChange(s, -1);
    const last = applyChange(s, -1);
    expect(last).toMatchObject({ onHand: 0, value: 0n });
  });

  it("refuses to go below zero", () => {
    expect(() => applyChange({ onHand: 2, value: 200n }, -3)).toThrow(RangeError);
  });
});

describe("inventory API", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let manager: Client;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await ensureRole(prisma, "Stock manager", ["catalog.view", "catalog.manage", "inventory.view", "inventory.receive", "inventory.adjust"]);
    await ensureRole(prisma, "Stock viewer", ["inventory.view", "catalog.view"]);
    await createUser(prisma, { email: "stock@example.com", fullName: "Hana Girma", password: PASSWORD, roleNames: ["Stock manager"] });
    manager = new Client(app);
    await manager.post("/auth/login", { email: "stock@example.com", password: PASSWORD });
  });

  afterAll(() => app.close());

  async function product(name: string, extra: Record<string, unknown> = {}) {
    const res = await manager.post("/catalog/products", { name, sellPrice: 4_500, ...extra });
    expect(res.status).toBe(201);
    return res.body as { id: string; sku: string };
  }

  async function assertLedgerMatches(productId: string) {
    const p = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    const movements = await prisma.stockMovement.findMany({ where: { productId }, orderBy: { id: "asc" } });
    expect(movements.reduce((sum, m) => sum + m.quantity, 0)).toBe(p.onHand);
    expect(movements.reduce((sum, m) => sum + m.totalCost, 0n)).toBe(p.stockValue);
    if (movements.length) expect(movements[movements.length - 1]!.valueAfter).toBe(p.stockValue);
  }

  it("creates products with generated SKUs and rejects duplicates", async () => {
    const soap = await product("Soap bar");
    expect(soap.sku).toMatch(/^P-\d{5}$/);
    expect((await manager.post("/catalog/products", { name: "Other", sku: soap.sku, sellPrice: 100 })).status).toBe(409);
    expect((await manager.post("/catalog/products", { name: "Bad", sellPrice: -1 })).status).toBe(400);
  });

  it("receives stock, keeps a running average and a matching ledger", async () => {
    const water = await product("Water 500ml", { reorderLevel: 5 });
    const supplier = await manager.post("/catalog/suppliers", { name: "Highland Water", tin: "0012345678" });
    expect(supplier.status).toBe(201);

    const first = await manager.post("/inventory/receipts", { supplierId: supplier.body.id, reference: "INV-1", lines: [{ productId: water.id, quantity: 24, unitCost: 1_500 }] });
    expect(first.status).toBe(201);
    expect(first.body.number).toMatch(/^GRN-\d{6}$/);
    expect(first.body.totalCost).toBe(36_000);

    await manager.post("/inventory/receipts", { lines: [{ productId: water.id, quantity: 12, unitCost: 1_800 }] });
    const after = (await manager.get(`/catalog/products/${water.id}`)).body;
    expect(after).toMatchObject({ onHand: 36, stockValue: 57_600, avgCost: 1_600, stockStatus: "ok" });

    const out = await manager.post("/inventory/adjustments", { productId: water.id, direction: "out", quantity: 32, reason: "damaged" });
    expect(out.status).toBe(201);
    expect(out.body).toMatchObject({ quantity: -32, totalCost: -51_200, onHandAfter: 4 });
    expect((await manager.get(`/catalog/products/${water.id}`)).body.stockStatus).toBe("low");

    await assertLedgerMatches(water.id);
  });

  it("refuses to sell or write off more than is in stock", async () => {
    const towel = await product("Towel rental");
    await manager.post("/inventory/receipts", { lines: [{ productId: towel.id, quantity: 2, unitCost: 5_000 }] });
    const res = await manager.post("/inventory/adjustments", { productId: towel.id, direction: "out", quantity: 3, reason: "theft" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("insufficient_stock");
  });

  it("validates adjustment reasons", async () => {
    const p = await product("Shaker");
    expect((await manager.post("/inventory/adjustments", { productId: p.id, direction: "in", quantity: 1, reason: "damaged" })).status).toBe(400);
    expect((await manager.post("/inventory/adjustments", { productId: p.id, direction: "in", quantity: 1, reason: "other" })).status).toBe(400);
    expect((await manager.post("/inventory/adjustments", { productId: p.id, direction: "in", quantity: 1, reason: "found", unitCost: 3_000 })).status).toBe(201);
  });

  it("stays consistent under concurrent stock changes", async () => {
    const bar = await product("Protein bar");
    await manager.post("/inventory/receipts", { lines: [{ productId: bar.id, quantity: 5, unitCost: 2_000 }] });
    const results = await Promise.all(
      Array.from({ length: 10 }, () => manager.post("/inventory/adjustments", { productId: bar.id, direction: "out", quantity: 1, reason: "internal_use" })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.body.code === "insufficient_stock")).toHaveLength(5);
    const p = await prisma.product.findUniqueOrThrow({ where: { id: bar.id } });
    expect(p).toMatchObject({ onHand: 0, stockValue: 0n });
    await assertLedgerMatches(bar.id);
  });

  it("turns a stock count into corrections", async () => {
    const a = await product("Gloves");
    const b = await product("Chalk");
    await manager.post("/inventory/receipts", { lines: [{ productId: a.id, quantity: 10, unitCost: 10_000 }, { productId: b.id, quantity: 4, unitCost: 2_500 }] });

    const res = await manager.post("/inventory/counts", { note: "Monthly count", lines: [{ productId: a.id, counted: 8 }, { productId: b.id, counted: 4 }] });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ adjusted: 1, unchanged: 1, valueChange: -20_000 });
    expect((await manager.get(`/catalog/products/${a.id}`)).body.onHand).toBe(8);
    await assertLedgerMatches(a.id);
  });

  it("blocks untracked and archived products from stock changes", async () => {
    const service = await product("Locker fee", { trackStock: false });
    expect((await manager.post("/inventory/receipts", { lines: [{ productId: service.id, quantity: 1, unitCost: 100 }] })).body.code).toBe("untracked_product");

    const old = await product("Old drink");
    await manager.post(`/catalog/products/${old.id}/archive`);
    expect((await manager.post("/inventory/receipts", { lines: [{ productId: old.id, quantity: 1, unitCost: 100 }] })).body.code).toBe("archived_product");
  });

  it("won't stop tracking a product that still has stock", async () => {
    const p = await product("Earplugs");
    await manager.post("/inventory/receipts", { lines: [{ productId: p.id, quantity: 3, unitCost: 500 }] });
    const res = await manager.patch(`/catalog/products/${p.id}`, { trackStock: false });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("has_stock");
  });

  it("enforces permissions", async () => {
    await createUser(prisma, { email: "viewer@example.com", fullName: "Dawit Haile", password: PASSWORD, roleNames: ["Stock viewer"] });
    const viewer = new Client(app);
    await viewer.post("/auth/login", { email: "viewer@example.com", password: PASSWORD });
    expect((await viewer.get("/catalog/products")).status).toBe(200);
    expect((await viewer.get("/inventory/summary")).status).toBe(200);
    expect((await viewer.post("/catalog/products", { name: "Nope", sellPrice: 1 })).status).toBe(403);
    const anyProduct = (await viewer.get("/catalog/products")).body[0];
    expect((await viewer.post("/inventory/adjustments", { productId: anyProduct.id, direction: "in", quantity: 1, reason: "found" })).status).toBe(403);
  });

  it("protects the ledger at the database level", async () => {
    await expect(prisma.$executeRawUnsafe(`UPDATE stock_movements SET quantity = 999`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM stock_receipts`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`UPDATE products SET on_hand = -1`)).rejects.toThrow(/products_on_hand_non_negative/);
  });

  it("audits stock changes and reports a summary", async () => {
    const log = await prisma.auditLog.findMany({ where: { action: { startsWith: "inventory." } } });
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["inventory.receive", "inventory.adjust", "inventory.count"]));
    const summary = (await manager.get("/inventory/summary")).body;
    expect(summary.productCount).toBeGreaterThan(0);
    expect(summary.outOfStock).toBeGreaterThan(0);
  });

  it("pages through movements", async () => {
    const first = await manager.get("/inventory/movements?limit=3");
    expect(first.body.entries).toHaveLength(3);
    const second = await manager.get(`/inventory/movements?limit=3&cursor=${first.body.nextCursor}`);
    expect(second.body.entries[0].id < first.body.entries[2].id).toBe(true);
  });
});
