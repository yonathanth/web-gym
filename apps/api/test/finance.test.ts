import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { addDays, businessToday, type SaleDetail } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { SETTING_KEYS } from "../src/settings/settings.keys.js";
import { Client, createApp, createUser, ensureRole, setCheckIn } from "./helpers.js";

const PASSWORD = "Strong-Till-Pass-47";
const MANAGER_PASSWORD = "Strong-Boss-Pass-58";

describe("point of sale, drawers and day close", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cashier: Client;
  let manager: Client;
  const today = businessToday();
  const ids = { water: "", plan: "", pass: "", member: "", membership: "", drawer: "", managerDrawer: "" };
  let saleA: SaleDetail;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await setCheckIn(app, true);
    await prisma.setting.upsert({ where: { key: SETTING_KEYS.approvalThreshold }, create: { key: SETTING_KEYS.approvalThreshold, value: 100_000 }, update: { value: 100_000 } });
    await ensureRole(prisma, "Till", [
      "sales.create", "sales.view", "sales.refund", "sales.void", "cash.operate", "catalog.view", "catalog.manage",
      "inventory.view", "inventory.receive", "members.view", "members.manage", "checkin.operate", "expenses.manage", "finance.view",
    ]);
    await ensureRole(prisma, "Shift lead", ["sales.create", "sales.view", "sales.view_all", "sales.discount", "sales.approve", "cash.operate", "cash.view", "cash.manage", "finance.view", "finance.close"]);
    await createUser(prisma, { email: "till@example.com", fullName: "Hanna Girma", password: PASSWORD, roleNames: ["Till"] });
    await createUser(prisma, { email: "lead@example.com", fullName: "Dawit Alemu", password: MANAGER_PASSWORD, roleNames: ["Shift lead"] });
    cashier = new Client(app);
    manager = new Client(app);
    expect((await cashier.post("/auth/login", { email: "till@example.com", password: PASSWORD })).status).toBe(200);
    expect((await manager.post("/auth/login", { email: "lead@example.com", password: MANAGER_PASSWORD })).status).toBe(200);

    ids.water = (await cashier.post("/catalog/products", { name: "Till water", sellPrice: 2_300 })).body.id;
    expect((await cashier.post("/inventory/receipts", { lines: [{ productId: ids.water, quantity: 10, unitCost: 1_000 }] })).status).toBe(201);
    ids.plan = (await cashier.post("/catalog/plans", { name: "Till monthly", kind: "single", durationValue: 1, durationUnit: "month", price: 250_000, access: ["gym"] })).body.id;
    ids.pass = (await cashier.post("/catalog/pass-types", { name: "Till gym day", area: "gym", price: 50_000 })).body.id;
    ids.member = (await cashier.post("/members", { fullName: "Tirunesh Dibaba" })).body.id;
    ids.membership = (await cashier.post("/memberships", { planId: ids.plan, ownerId: ids.member, startDate: today })).body.id;
  });

  afterAll(() => app.close());

  const sell = (client: Client, body: Record<string, unknown>) => client.post("/sales", { clientRef: randomUUID(), ...body });
  const onHand = async () => (await prisma.product.findUniqueOrThrow({ where: { id: ids.water } })).onHand;

  it("refuses to sell without an open drawer", async () => {
    const res = await sell(cashier, { lines: [{ kind: "product", productId: ids.water, quantity: 1 }], payments: [{ method: "cash", amount: 2_300 }] });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("drawer_closed");
  });

  it("opens one drawer per person", async () => {
    const res = await cashier.post("/drawers/open", { openingFloat: 50_000 });
    expect(res.status).toBe(201);
    ids.drawer = res.body.id;
    expect((await cashier.post("/drawers/open", { openingFloat: 0 })).status).toBe(409);
    const mine = await cashier.get("/drawers/mine");
    expect(mine.body.drawer).toMatchObject({ id: ids.drawer, blind: true, expected: null });
  });

  it("sells products, a membership and day passes in one cart, without needing a reference", async () => {
    const body = {
      clientRef: randomUUID(),
      lines: [
        { kind: "product", productId: ids.water, quantity: 2 },
        { kind: "membership", membershipId: ids.membership },
        { kind: "day_pass", passProductId: ids.pass, quantity: 2, holderName: "Walk-in" },
      ],
      payments: [{ method: "telebirr", amount: 354_600 }],
    };
    const res = await cashier.post("/sales", body);
    expect(res.status).toBe(201);
    saleA = res.body;
    expect(saleA).toMatchObject({ subtotal: 354_600, discount: 0, total: 354_600, tax: 600 + 32_609 + 13_043, change: null, status: "completed" });
    expect(saleA.payments).toEqual([{ method: "telebirr", amount: 354_600, reference: null }]);
    expect(saleA.number).toMatch(/^S-\d{6}$/);
    expect(saleA.lines[2]!.passes).toHaveLength(2);
    expect(saleA.customer?.id).toBe(ids.member);
    expect(await onHand()).toBe(8);
    const membership = await prisma.membership.findUniqueOrThrow({ where: { id: ids.membership } });
    expect(membership).toMatchObject({ state: "active", saleId: saleA.id });

    const replay = await cashier.post("/sales", body);
    expect(replay.body.id).toBe(saleA.id);
    expect(await prisma.sale.count({ where: { clientRef: body.clientRef } })).toBe(1);
    expect((await manager.post("/sales", body)).status).toBe(409);
  });

  it("validates payments and discounts", async () => {
    const line = [{ kind: "product", productId: ids.water, quantity: 1 }];
    const short = await sell(cashier, { lines: line, payments: [{ method: "cash", amount: 2_000 }] });
    expect(short.body.code).toBe("payment_mismatch");
    expect((await sell(cashier, { lines: line, payments: [{ method: "cash", amount: 1_300 }, { method: "telebirr", amount: 500 }] })).body.code).toBe("payment_mismatch");
    const discount = await sell(cashier, { lines: [{ ...line[0], discount: 300 }], discountReason: "Regular", payments: [{ method: "cash", amount: 2_000 }] });
    expect(discount.status).toBe(403);
    expect((await sell(cashier, { lines: [{ kind: "membership", membershipId: ids.membership }], payments: [{ method: "cash", amount: 250_000 }] })).body.code).toBe("not_pending");
    expect((await sell(cashier, { lines: [{ kind: "product", productId: ids.water, quantity: 50 }], payments: [{ method: "cash", amount: 115_000 }] })).body.code).toBe("insufficient_stock");
  });

  it("lets a permitted user discount with a reason", async () => {
    ids.managerDrawer = (await manager.post("/drawers/open", { openingFloat: 0 })).body.id;
    const noReason = await sell(manager, { lines: [{ kind: "product", productId: ids.water, quantity: 1, discount: 300 }], payments: [{ method: "card", amount: 2_000, reference: "CARD1234" }] });
    expect(noReason.status).toBe(400);
    const res = await sell(manager, {
      lines: [{ kind: "product", productId: ids.water, quantity: 1, discount: 300 }],
      discountReason: "Staff price",
      payments: [{ method: "card", amount: 2_000, reference: "CARD1234" }],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ subtotal: 2_300, discount: 300, total: 2_000, tax: 261 });
    expect(await onHand()).toBe(7);
  });

  it("shows staff without view-all only their own sales from today, and hides costs without inventory access", async () => {
    const leadSale = await prisma.sale.findFirstOrThrow({ where: { cashier: { email: "lead@example.com" } } });
    const ownSales = (await cashier.get("/sales?from=2000-01-01")).body.entries as { cashier: { fullName: string }; businessDate: string }[];
    expect(ownSales.length).toBeGreaterThan(0);
    expect(ownSales.every((e) => e.cashier.fullName === "Hanna Girma")).toBe(true);
    expect((await cashier.get(`/sales/${leadSale.id}`)).status).toBe(404);
    expect((await manager.get(`/sales/${leadSale.id}`)).status).toBe(200);
    const everyone = (await manager.get("/sales")).body.entries as { cashier: { fullName: string } }[];
    expect(new Set(everyone.map((e) => e.cashier.fullName)).size).toBeGreaterThan(1);

    await ensureRole(prisma, "Counter only", ["catalog.view", "sales.create", "sales.view"]);
    await createUser(prisma, { email: "counter@example.com", fullName: "Lidya Assefa", password: PASSWORD, roleNames: ["Counter only"] });
    const counter = new Client(app);
    expect((await counter.post("/auth/login", { email: "counter@example.com", password: PASSWORD })).status).toBe(200);
    const product = (await counter.get(`/catalog/products/${ids.water}`)).body;
    expect(product).toMatchObject({ avgCost: null, stockValue: null, onHand: 7 });
    expect(((await counter.get("/catalog/products")).body as { avgCost: number | null }[]).every((p) => p.avgCost === null)).toBe(true);
    expect((await cashier.get(`/catalog/products/${ids.water}`)).body.avgCost).toBe(1_000);
  });

  it("refunds part of a sale and restocks", async () => {
    const waterLine = saleA.lines[0]!;
    const res = await cashier.post(`/sales/${saleA.id}/refund`, { lines: [{ saleLineId: waterLine.id, quantity: 1 }], reason: "Bottle was leaking", payments: [{ method: "cash", amount: 2_300 }] });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("partially_refunded");
    expect(res.body.refunds[0]).toMatchObject({ kind: "refund", total: 2_300 });
    expect(await onHand()).toBe(8);
    const again = await cashier.post(`/sales/${saleA.id}/refund`, { lines: [{ saleLineId: waterLine.id, quantity: 2 }], reason: "Second try", payments: [{ method: "cash", amount: 4_600 }] });
    expect(again.body.code).toBe("refund_too_many");
  });

  it("needs a second person to approve refunds above the limit", async () => {
    const line = saleA.lines[1]!;
    const body = { lines: [{ saleLineId: line.id, quantity: 1 }], reason: "Moving to another city", payments: [{ method: "telebirr", amount: 250_000, reference: "TBREFUND01" }] };
    expect((await cashier.post(`/sales/${saleA.id}/refund`, body)).body.code).toBe("approval_required");
    expect((await cashier.post(`/sales/${saleA.id}/refund`, { ...body, approval: { email: "lead@example.com", password: "wrong-password-1" } })).body.code).toBe("approval_invalid");
    expect((await cashier.post(`/sales/${saleA.id}/refund`, { ...body, approval: { email: "till@example.com", password: PASSWORD } })).body.code).toBe("approval_invalid");
    const ok = await cashier.post(`/sales/${saleA.id}/refund`, { ...body, approval: { email: "lead@example.com", password: MANAGER_PASSWORD } });
    expect(ok.status).toBe(200);
    expect(ok.body.refunds[1]).toMatchObject({ total: 250_000, approvedBy: { fullName: "Dawit Alemu" } });
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: ids.membership } })).state).toBe("cancelled");
    expect((await prisma.user.findUniqueOrThrow({ where: { email: "lead@example.com" } })).failedLoginCount).toBe(0);
  });

  it("voids today's sales but not once a pass has been used", async () => {
    const b = await sell(cashier, { lines: [{ kind: "product", productId: ids.water, quantity: 1 }], payments: [{ method: "cash", amount: 2_300 }] });
    const voided = await cashier.post(`/sales/${b.body.id}/void`, { reason: "Rang up by mistake" });
    expect(voided.status).toBe(200);
    expect(voided.body.status).toBe("voided");
    expect(voided.body.refunds[0].payments).toEqual([{ method: "cash", amount: 2_300, reference: null }]);
    expect((await cashier.post(`/sales/${b.body.id}/refund`, { lines: [{ saleLineId: b.body.lines[0].id, quantity: 1 }], reason: "Again please", payments: [] })).body.code).toBe("sale_voided");
    expect(await onHand()).toBe(8);

    const c = await sell(cashier, { lines: [{ kind: "day_pass", passProductId: ids.pass, quantity: 1 }], payments: [{ method: "cash", amount: 50_000 }] });
    const code = c.body.lines[0].passes[0].code;
    expect((await cashier.post("/check-ins", { area: "gym", scan: code })).body.allowed).toBe(true);
    expect((await cashier.post(`/sales/${c.body.id}/void`, { reason: "Changed their mind" })).body.code).toBe("pass_used");
  });

  it("tracks expenses and drawer movements, and closes drawers blind with a variance", async () => {
    const expense = await cashier.post("/expenses", { date: today, category: "cleaning", description: "Mop heads", amount: 1_000, method: "cash", fromDrawer: true });
    expect(expense.status).toBe(201);
    expect(expense.body.number).toMatch(/^EX-\d{6}$/);
    expect((await cashier.post("/expenses", { date: today, category: "rent", description: "Rent", amount: 1_000, method: "bank" })).status).toBe(400);
    expect((await manager.post(`/drawers/${ids.drawer}/movements`, { type: "pay_out", amount: 10_000, reason: "Bank deposit" })).status).toBe(201);
    expect((await manager.post(`/drawers/${ids.drawer}/movements`, { type: "pay_out", amount: 10_000_000, reason: "Too much" })).body.code).toBe("insufficient_cash");

    const seen = await manager.get(`/drawers/${ids.drawer}`);
    const expected = 50_000 - 2_300 + 2_300 - 2_300 + 50_000 - 1_000 - 10_000;
    expect(seen.body.expected).toBe(expected);
    expect((await cashier.get(`/drawers/${ids.drawer}`)).body.expected).toBeNull();

    expect((await manager.post(`/drawers/${ids.drawer}/close`, { counted: 0 })).status).toBe(403);
    const closed = await cashier.post(`/drawers/${ids.drawer}/close`, { counted: expected - 100 });
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ status: "closed", expected, counted: expected - 100, variance: -100 });
    expect((await cashier.post(`/drawers/${ids.drawer}/close`, { counted: 0 })).status).toBe(409);
  });

  it("reconciles the day to the santim and locks it when closed", async () => {
    const list = (await manager.get(`/finance/days?from=${addDays(today, -400)}&to=${today}`)).status;
    expect(list).toBe(400);
    const listed = (await manager.get(`/finance/days?from=2000-01-01&to=2000-01-31`)).body as { active: boolean }[];
    expect(listed).toHaveLength(31);
    expect(listed.every((d) => !d.active)).toBe(true);
    const recent = (await manager.get("/finance/days")).body as { date: string; active: boolean }[];
    expect(recent.find((d) => d.date === today)?.active).toBe(true);

    const day = await manager.get(`/finance/days/${today}`);
    expect(day.status).toBe(200);
    const s = day.body;
    const paid = Object.values(s.payments as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(paid + s.withheld + s.creditChange).toBe(s.netSales);
    expect(s.payments).toMatchObject({ telebirr: 104_600, card: 2_000 });
    expect(s.expenses.total).toBe(1_000);
    expect(s.costOfGoods).toBe(2_000);

    const blocked = await manager.post(`/finance/days/${today}/close`, {});
    expect(blocked.body.code).toBe("drawers_open");
    expect((await manager.post(`/drawers/${ids.managerDrawer}/close`, { counted: 0 })).body.variance).toBe(0);

    const closed = await manager.post(`/finance/days/${today}/close`, { note: "All good" });
    expect(closed.status).toBe(200);
    expect(closed.body.closed).toMatchObject({ note: "All good", by: { fullName: "Dawit Alemu" } });
    expect((await manager.post(`/finance/days/${today}/close`, {})).status).toBe(409);

    expect((await cashier.post("/drawers/open", { openingFloat: 0 })).body.code).toBe("day_closed");
    expect((await cashier.post("/expenses", { date: today, category: "other", description: "Late", amount: 100, method: "cash" })).body.code).toBe("day_closed");
    const late = await cashier.post(`/sales/${saleA.id}/refund`, { lines: [{ saleLineId: saleA.lines[0]!.id, quantity: 1 }], reason: "After close", payments: [{ method: "cash", amount: 2_300 }] });
    expect(late.body.code).toBe("day_closed");
    await expect(prisma.$executeRaw`INSERT INTO cash_movements (id, session_id, type, amount, reason, business_date, actor_id) SELECT gen_random_uuid(), id, 'pay_in', 1, 'x', business_date, user_id FROM cash_sessions WHERE business_date = ${today}::date LIMIT 1`).rejects.toThrow(/closed/);
  });

  it("keeps the finance tables append-only", async () => {
    await expect(prisma.$executeRaw`UPDATE sales SET note = 'edited'`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM payments`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`UPDATE cash_sessions SET counted_cash = 0`).rejects.toThrow(/closed/);
  });
});
