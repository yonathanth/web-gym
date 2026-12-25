import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { addDays, businessToday, type CreditSaleEntry, type Dashboard, type DaySummary, type DrawerReport, type SaleDetail, type VatReport } from "@gym/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FISCAL_PROVIDER } from "../src/fiscal/fiscal.provider.js";
import { FiscalService } from "../src/fiscal/fiscal.service.js";
import type { FiscalSimulator } from "../src/fiscal/simulator.provider.js";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole } from "./helpers.js";

const PASSWORD = "Strong-Credit-Pass-61";
const today = businessToday();

describe("companies, credit, debit notes, withholding and promotions", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let boss: Client;
  let desk: Client;
  let fiscal: FiscalService;
  let simulator: FiscalSimulator;
  let mat: string;
  let company: string;

  beforeAll(async () => {
    process.env.FISCAL_PROVIDER = "simulator";
    ({ app, prisma } = await createApp());
    fiscal = app.get(FiscalService);
    simulator = app.get(FISCAL_PROVIDER);
    await ensureRole(prisma, "Credit boss", [
      "sales.create", "sales.view", "sales.view_all", "sales.refund", "sales.void", "sales.credit", "sales.debit", "sales.discount", "cash.operate", "cash.view",
      "catalog.view", "catalog.manage", "inventory.receive", "members.view", "members.manage", "finance.view", "analytics.view", "dashboard.view",
    ]);
    await ensureRole(prisma, "Credit desk", ["sales.create", "sales.view", "cash.operate"]);
    await createUser(prisma, { email: "boss@credit.test", password: PASSWORD, roleNames: ["Credit boss"] });
    await createUser(prisma, { email: "desk@credit.test", password: PASSWORD, roleNames: ["Credit desk"] });
    boss = new Client(app);
    desk = new Client(app);
    for (const [c, email] of [[boss, "boss@credit.test"], [desk, "desk@credit.test"]] as const) {
      expect((await c.post("/auth/login", { email, password: PASSWORD })).status).toBe(200);
      expect((await c.post("/drawers/open", { openingFloat: 0 })).status).toBe(201);
    }
    mat = (await boss.post("/catalog/products", { name: "Credit mat", sellPrice: 11_500, trackStock: false })).body.id;
    const created = await boss.post("/companies", { name: "Abay Trading PLC", tin: "0012345678", phone: "0911 223344", city: "Addis Ababa" });
    expect(created.status).toBe(201);
    company = created.body.id;
  });

  afterAll(async () => {
    delete process.env.FISCAL_PROVIDER;
    await app.close();
  });

  beforeEach(() => {
    simulator.mode = "ok";
  });

  const post = (client: Client, body: object, quantity = 1) => client.post("/sales", { clientRef: randomUUID(), lines: [{ kind: "product", productId: mat, quantity }], ...body });
  const cash = (amount: number) => [{ method: "cash", amount }];
  const credit = { credit: { dueDate: addDays(today, 30) } };
  const onCredit = async (quantity = 1): Promise<SaleDetail> => {
    const res = await post(boss, { ...credit, companyId: company }, quantity);
    expect(res.status).toBe(201);
    return res.body;
  };
  const pay = (id: string, body: object) => boss.post(`/sales/${id}/payments`, { clientRef: randomUUID(), ...body });
  const settle = async () => {
    await fiscal.processDue();
    await fiscal.processDue();
  };
  const reconciles = async () => {
    const day = (await boss.get(`/finance/days/${today}`)).body as DaySummary;
    const paid = Object.values(day.payments).reduce((a, b) => a + b, 0);
    expect(day.netSales).toBe(paid + day.withheld + day.creditChange);
    const vat = (await boss.get(`/analytics/vat?from=${today}&to=${today}`)).body as VatReport;
    expect(vat.totals).toMatchObject({ total: day.netSales, tax: day.netTax });
    return day;
  };

  it("checks companies and their TIN", async () => {
    expect((await boss.post("/companies", { name: "Bad TIN", tin: "123" })).status).toBe(400);
    expect((await boss.post("/companies", { name: "Same TIN", tin: "0012345678" })).status).toBe(409);
    expect((await desk.post("/companies", { name: "Not allowed", tin: "0012345679" })).status).toBe(403);
    expect((await desk.get("/companies?search=Abay")).body).toHaveLength(1);
  });

  it("needs permission, a known customer and a future date to sell on credit", async () => {
    expect((await post(desk, { ...credit, companyId: company })).status).toBe(403);
    expect((await post(boss, credit)).body.code).toBe("customer_required");
    expect((await post(boss, { companyId: company, credit: { dueDate: addDays(today, -1) } })).body.code).toBe("bad_due_date");
    expect((await post(boss, { ...credit, companyId: company, payments: cash(5_000) })).body.code).toBe("credit_payment");
    expect((await post(boss, { payments: cash(5_000) })).body.code).toBe("payment_mismatch");
  });

  it("collects a credit sale in instalments and reports each one", async () => {
    const sale = await onCredit();
    expect(sale).toMatchObject({ credit: true, company: { tin: "0012345678" }, balance: { outstanding: 11_500, received: 0 } });
    expect(((await boss.get("/sales/credit")).body as CreditSaleEntry[]).find((s) => s.id === sale.id)).toMatchObject({ outstanding: 11_500, customer: "Abay Trading PLC", overdue: false });
    await reconciles();

    expect((await pay(sale.id, { payments: cash(11_501) })).body.code).toBe("overpaid");
    const clientRef = randomUUID();
    const first = await boss.post(`/sales/${sale.id}/payments`, { clientRef, payments: cash(5_000) });
    expect(first.body.balance.outstanding).toBe(6_500);
    const again = await boss.post(`/sales/${sale.id}/payments`, { clientRef, payments: cash(5_000) });
    expect(again.body.balance.outstanding).toBe(6_500);
    expect((await pay(sale.id, { payments: [{ method: "bank", amount: 6_500 }] })).body.balance.outstanding).toBe(0);
    expect((await pay(sale.id, { payments: cash(1) })).body.code).toBe("nothing_owed");
    expect(((await boss.get("/sales/credit")).body as CreditSaleEntry[]).some((s) => s.id === sale.id)).toBe(false);

    await settle();
    const after = (await boss.get(`/sales/${sale.id}`)).body as SaleDetail;
    expect(after.fiscal).toMatchObject({ state: "issued", rrn: null, rrnPending: false });
    expect(after.receipts).toHaveLength(2);
    for (const r of after.receipts) expect(r.fiscal).toMatchObject({ state: "issued", rrn: expect.stringMatching(/^test-rrn-/) });
    expect(simulator.requests.find((r) => r.reference === sale.number)!.payload).toMatchObject({ buyer: { type: "company", tin: "0012345678" }, payments: [], dueDate: credit.credit.dueDate });
    await reconciles();
  });

  it("does not take two simultaneous payments beyond what is owed", async () => {
    const sale = await onCredit();
    const results = await Promise.all([pay(sale.id, { payments: cash(11_500) }), pay(sale.id, { payments: cash(11_500) })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await boss.get(`/sales/${sale.id}`)).body.balance).toMatchObject({ received: 11_500, outstanding: 0 });
  });

  it("refunds an unpaid credit sale without paying money back", async () => {
    const sale = await onCredit(2);
    await pay(sale.id, { payments: cash(13_000) });
    const refund = (payments: object[]) => boss.post(`/sales/${sale.id}/refund`, { lines: [{ saleLineId: sale.lines[0]!.id, quantity: 1 }], reason: "Returned one", payments });
    expect((await refund(cash(11_500))).body.code).toBe("payment_mismatch");
    const res = await refund(cash(1_500));
    expect(res.body.balance).toEqual({ charged: 11_500, received: 11_500, withheld: 0, outstanding: 0 });
    await reconciles();
  });

  it("voids an untouched credit sale but not one with payments", async () => {
    const sale = await onCredit();
    expect((await boss.post(`/sales/${sale.id}/void`, { reason: "Wrong company" })).body).toMatchObject({ status: "voided", balance: { outstanding: 0 } });
    const paid = await onCredit();
    await pay(paid.id, { payments: cash(1_000) });
    expect((await boss.post(`/sales/${paid.id}/void`, { reason: "Wrong company" })).body.code).toBe("void_has_history");
    await reconciles();
  });

  it("records tax withheld by a company", async () => {
    expect((await post(boss, { withholdingRateBp: 300, payments: cash(11_200) })).body.code).toBe("company_required");
    expect((await post(boss, { withholdingRateBp: 300, companyId: company, payments: cash(11_500) })).body.code).toBe("payment_mismatch");
    const res = await post(boss, { withholdingRateBp: 300, companyId: company, payments: cash(11_200) });
    expect(res.body).toMatchObject({ withholding: { base: 10_000, amount: 300 }, balance: { received: 11_200, withheld: 300, outstanding: 0 } });
    await settle();
    const sale = (await boss.get(`/sales/${res.body.id}`)).body as SaleDetail;
    expect(sale.withholding!.fiscal).toMatchObject({ state: "issued", irn: sale.fiscal!.irn });
    await reconciles();

    const refunded = await boss.post(`/sales/${sale.id}/refund`, { lines: [{ saleLineId: sale.lines[0]!.id, quantity: 1 }], reason: "Order cancelled", payments: cash(11_200) });
    expect(refunded.body.balance).toEqual({ charged: 0, received: 0, withheld: 0, outstanding: 0 });
    await reconciles();

    const later = await onCredit();
    expect((await pay(later.id, { withholdingRateBp: 300, payments: cash(11_200) })).body.balance).toMatchObject({ outstanding: 0, withheld: 300 });
    expect((await pay((await onCredit()).id, { withholdingRateBp: 300 })).body.balance.outstanding).toBe(11_200);
    await reconciles();
  });

  it("charges more with a debit note and refunds it with the item", async () => {
    const sold = (await post(boss, { payments: cash(11_500) })).body as SaleDetail;
    const line = sold.lines[0]!.id;
    const body = { clientRef: randomUUID(), reason: "Priced too low", lines: [{ saleLineId: line, quantity: 1, unitAmount: 2_300 }] };
    expect((await desk.post(`/sales/${sold.id}/debit-notes`, body)).status).toBe(403);
    expect((await boss.post(`/sales/${sold.id}/debit-notes`, body)).body.code).toBe("payment_mismatch");
    const res = await boss.post(`/sales/${sold.id}/debit-notes`, { ...body, payments: cash(2_300) });
    expect(res.body).toMatchObject({ balance: { charged: 13_800, outstanding: 0 }, debitNotes: [{ total: 2_300, tax: 300 }], payments: [{ amount: 11_500 }] });
    await settle();
    expect(((await boss.get(`/sales/${sold.id}`)).body as SaleDetail).debitNotes[0]!.fiscal).toMatchObject({ state: "issued" });
    await reconciles();
    const refunded = await boss.post(`/sales/${sold.id}/refund`, { lines: [{ saleLineId: line, quantity: 1 }], reason: "Returned item", payments: cash(13_800) });
    expect(refunded.body.balance.charged).toBe(0);
    expect((await boss.post(`/sales/${sold.id}/debit-notes`, { ...body, clientRef: randomUUID(), payments: cash(2_300) })).body.code).toBe("already_refunded");
    await reconciles();
  });

  it("applies promotions and coupons on the server's terms", async () => {
    const dates = { startsOn: today, endsOn: today };
    const auto = (await boss.post("/promotions", { name: "Ten off", kind: "percent", value: 1_000, scope: "product", ...dates })).body;
    const coupon = (await boss.post("/promotions", { name: "Launch", code: "launch-1", kind: "amount", value: 1_500, usageLimit: 1, ...dates })).body;
    expect(coupon).toMatchObject({ code: "LAUNCH-1", status: "active" });
    expect((await desk.get("/pos/catalog")).body.promotions).toEqual([expect.objectContaining({ id: auto.id })]);

    const plain = await post(desk, { promotion: { id: auto.id }, payments: cash(10_350) });
    expect(plain.body).toMatchObject({ total: 10_350, discount: 1_150, promotion: { name: "Ten off", discount: 1_150 } });
    expect((await desk.get("/pos/coupons/nope-1")).status).toBe(404);
    expect((await desk.get("/pos/coupons/launch-1")).body.id).toBe(coupon.id);
    expect((await post(desk, { promotion: { id: coupon.id }, payments: cash(10_000) })).body.code).toBe("bad_promotion");
    const race = await Promise.all([1, 2].map(() => post(desk, { promotion: { id: coupon.id, code: "launch-1" }, payments: cash(10_000) })));
    expect(race.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await desk.get("/pos/coupons/launch-1")).status).toBe(404);
    await boss.post(`/promotions/${auto.id}/archive`);
    expect((await post(desk, { promotion: { id: auto.id }, payments: cash(10_350) })).body.code).toBe("bad_promotion");
  });

  it("carries excise and HS codes to the invoice", async () => {
    const id = (await boss.post("/catalog/products", { name: "Taxed drink", sellPrice: 12_650, exciseRateBp: 1_000, hsCode: "2202.10", trackStock: false })).body.id;
    const res = await boss.post("/sales", { clientRef: randomUUID(), lines: [{ kind: "product", productId: id, quantity: 1 }], payments: cash(12_650) });
    expect(res.body.lines[0]).toMatchObject({ net: 11_000, excise: 1_000, tax: 1_650 });
    await settle();
    expect(simulator.requests.find((r) => r.reference === res.body.number)!.payload.lines[0]).toMatchObject({ hsCode: "2202.10", exciseRateBp: 1_000, excise: 1_000 });
  });

  it("fills in an RRN that arrives after the invoice", async () => {
    simulator.mode = "late_rrn";
    const sale = (await post(boss, { payments: cash(11_500) })).body as SaleDetail;
    await fiscal.processDue();
    expect(((await boss.get(`/sales/${sale.id}`)).body as SaleDetail).fiscal).toMatchObject({ state: "issued", rrn: null, rrnPending: true });
    await prisma.fiscalDocument.updateMany({ where: { saleId: sale.id }, data: { nextAttemptAt: new Date(0) } });
    await fiscal.processDue();
    expect(((await boss.get(`/sales/${sale.id}`)).body as SaleDetail).fiscal).toMatchObject({ rrn: expect.stringMatching(/^test-rrn-/), rrnPending: false });
    expect(simulator.requests.filter((r) => r.reference === sale.number)).toHaveLength(1);
    await expect(prisma.fiscalDocument.updateMany({ where: { saleId: sale.id }, data: { rrn: "changed" } })).rejects.toThrow();
  });

  it("prints X while open and Z after closing, without breaking the blind count", async () => {
    const mine = (await desk.get("/drawers/mine")).body.drawer.id as string;
    expect((await desk.get(`/drawers/${mine}/report`)).body.code).toBe("drawer_open");
    const x = (await boss.get(`/drawers/${mine}/report`)).body as DrawerReport;
    expect(x).toMatchObject({ kind: "X", sales: { count: 2, total: 20_350 }, byMethod: { cash: 20_350 } });
    await desk.post(`/drawers/${mine}/close`, { counted: 20_350 });
    const z = (await desk.get(`/drawers/${mine}/report`)).body as DrawerReport;
    expect(z).toMatchObject({ kind: "Z", net: 20_350, drawer: { variance: 0 } });
    expect(z.vat.reduce((a, v) => a + v.total, 0)).toBe(z.net);
  });

  it("shows what is owed on the dashboard and keeps the ledgers append-only", async () => {
    const owed = (await boss.get("/sales/credit")).body as CreditSaleEntry[];
    const dash = (await boss.get("/analytics/dashboard")).body as Dashboard;
    expect(dash.receivables).toMatchObject({ count: owed.length, total: owed.reduce((a, s) => a + s.outstanding, 0), overdueCount: 0 });
    expect((await desk.get("/sales/credit")).status).toBe(403);
    await expect(prisma.saleReceipt.updateMany({ data: { total: 1 } })).rejects.toThrow();
    await expect(prisma.withholding.deleteMany()).rejects.toThrow();
    await expect(prisma.debitNote.deleteMany()).rejects.toThrow();
  });
});
