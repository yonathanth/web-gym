import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import type { FiscalEntry, SaleDetail } from "@gym/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { FISCAL_PROVIDER } from "../src/fiscal/fiscal.provider.js";
import { FiscalService } from "../src/fiscal/fiscal.service.js";
import type { FiscalSimulator } from "../src/fiscal/simulator.provider.js";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole } from "./helpers.js";

const PASSWORD = "Strong-Fiscal-Pass-61";

describe("fiscal receipts", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let client: Client;
  let fiscal: FiscalService;
  let simulator: FiscalSimulator;
  let water: string;

  beforeAll(async () => {
    process.env.FISCAL_PROVIDER = "simulator";
    ({ app, prisma } = await createApp());
    fiscal = app.get(FiscalService);
    simulator = app.get(FISCAL_PROVIDER);
    await ensureRole(prisma, "Fiscal till", ["sales.create", "sales.view", "sales.refund", "sales.void", "cash.operate", "catalog.manage", "inventory.receive", "fiscal.manage"]);
    await ensureRole(prisma, "Plain till", ["sales.create", "sales.view"]);
    await createUser(prisma, { email: "fiscal@example.com", password: PASSWORD, roleNames: ["Fiscal till"] });
    await createUser(prisma, { email: "plain@example.com", password: PASSWORD, roleNames: ["Plain till"] });
    client = new Client(app);
    expect((await client.post("/auth/login", { email: "fiscal@example.com", password: PASSWORD })).status).toBe(200);
    water = (await client.post("/catalog/products", { name: "Fiscal water", sellPrice: 2_300 })).body.id;
    expect((await client.post("/inventory/receipts", { lines: [{ productId: water, quantity: 100, unitCost: 1_000 }] })).status).toBe(201);
    expect((await client.post("/drawers/open", { openingFloat: 0 })).status).toBe(201);
  });

  afterAll(async () => {
    delete process.env.FISCAL_PROVIDER;
    await app.close();
  });

  beforeEach(() => {
    simulator.mode = "ok";
    simulator.canFind = true;
  });

  const sell = async (quantity = 1): Promise<SaleDetail> => {
    const res = await client.post("/sales", { clientRef: randomUUID(), lines: [{ kind: "product", productId: water, quantity }], payments: [{ method: "cash", amount: 2_300 * quantity }] });
    expect(res.status).toBe(201);
    return res.body;
  };
  const load = async (id: string): Promise<SaleDetail> => (await client.get(`/sales/${id}`)).body;
  const docOf = (saleId: string) => prisma.fiscalDocument.findFirstOrThrow({ where: { saleId, kind: "invoice" } });
  const sent = (reference: string) => simulator.requests.filter((r) => r.reference === reference).length;
  const makeDue = (saleId: string) => prisma.fiscalDocument.updateMany({ where: { saleId, state: "pending" }, data: { nextAttemptAt: new Date(0) } });
  const expireLock = (saleId: string) => prisma.fiscalDocument.updateMany({ where: { saleId, state: "sending" }, data: { lockedUntil: new Date(0) } });

  it("records the sale first and issues the receipt in the background", async () => {
    const sale = await sell(2);
    expect(sale.fiscal).toMatchObject({ state: "pending", test: true, irn: null });
    await fiscal.processDue();
    const after = await load(sale.id);
    expect(after.fiscal).toMatchObject({ state: "issued", irn: expect.stringMatching(/^test-[0-9a-f]{64}$/) });
    expect(after.fiscal!.qrDataUrl).toMatch(/^data:image\/png/);
    const request = simulator.requests.find((r) => r.reference === sale.number)!;
    expect(request.payload).toMatchObject({ net: 4_000, tax: 600, total: 4_600, payments: [{ method: "cash", amount: 4_600 }] });
    await fiscal.processDue();
    expect(sent(sale.number)).toBe(1);
  });

  it("keeps selling while the provider is down and catches up later", async () => {
    simulator.mode = "down";
    const sale = await sell();
    await fiscal.processDue();
    const waiting = await docOf(sale.id);
    expect(waiting).toMatchObject({ state: "pending", attempts: 1 });
    expect(waiting.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    simulator.mode = "ok";
    await fiscal.processDue();
    expect((await docOf(sale.id)).state).toBe("pending");
    await makeDue(sale.id);
    await fiscal.processDue();
    expect((await docOf(sale.id)).state).toBe("issued");
  });

  it("never registers a sale twice when the reply is lost", async () => {
    simulator.mode = "lost_reply";
    const sale = await sell();
    await fiscal.processDue();
    expect((await docOf(sale.id)).state).toBe("issued");
    expect(sent(sale.number)).toBe(1);
  });

  it("holds an unanswered document until the provider can say what happened", async () => {
    simulator.mode = "timeout";
    const sale = await sell();
    await fiscal.processDue();
    expect((await docOf(sale.id)).state).toBe("sending");
    simulator.mode = "ok";
    await fiscal.processDue();
    expect(sent(sale.number)).toBe(1);
    await expireLock(sale.id);
    await fiscal.processDue();
    expect((await docOf(sale.id)).state).toBe("pending");
    await makeDue(sale.id);
    await fiscal.processDue();
    expect((await docOf(sale.id)).state).toBe("issued");
    expect(sent(sale.number)).toBe(2);
  });

  it("asks a person when the provider can't be searched by our reference", async () => {
    simulator.mode = "lost_reply";
    simulator.canFind = false;
    const [first, second] = [await sell(), await sell()];
    await fiscal.processDue();
    const doc = await docOf(first.id);
    expect(doc.state).toBe("unconfirmed");
    simulator.mode = "ok";
    await makeDue(first.id);
    await fiscal.processDue();
    expect(sent(first.number)).toBe(1);

    const list = (await client.get("/fiscal?filter=attention")).body.entries as FiscalEntry[];
    expect(list.map((e) => e.reference)).toEqual(expect.arrayContaining([first.number, second.number]));
    expect((await client.get("/analytics/dashboard")).status).toBe(403);
    expect((await client.get("/fiscal/summary")).body).toMatchObject({ provider: "simulator", test: true, attention: 2 });

    expect((await client.post(`/fiscal/${doc.id}/retry`)).body.code).toBe("check_first");
    expect((await client.post(`/fiscal/${doc.id}/confirm`, { irn: "no" })).status).toBe(400);
    const confirmed = await client.post(`/fiscal/${doc.id}/confirm`, { irn: "abcdef123456", rrn: "" });
    expect(confirmed.body).toMatchObject({ state: "issued", irn: "abcdef123456", rrn: null });
    expect((await client.post(`/fiscal/${doc.id}/confirm`, { irn: "abcdef999999" })).body.code).toBe("not_unconfirmed");

    const other = await docOf(second.id);
    expect((await client.post(`/fiscal/${other.id}/retry`, { notRegistered: true })).body.state).toBe("pending");
    await fiscal.processDue();
    expect((await docOf(second.id)).state).toBe("issued");
    expect(await prisma.auditLog.count({ where: { action: { in: ["fiscal.confirm", "fiscal.retry"] }, entityId: { in: [doc.id, other.id] } } })).toBe(2);
  });

  it("stops on a refusal until someone sends it again", async () => {
    simulator.mode = "reject";
    const sale = await sell();
    await fiscal.processDue();
    const doc = await docOf(sale.id);
    expect(doc).toMatchObject({ state: "failed", lastError: "The simulated provider refused this document." });
    simulator.mode = "ok";
    await fiscal.processDue();
    expect(sent(sale.number)).toBe(1);
    expect((await client.post(`/fiscal/${doc.id}/retry`)).status).toBe(200);
    await fiscal.processDue();
    expect((await docOf(sale.id)).state).toBe("issued");
  });

  it("sends a credit note for a refund, only after the invoice is issued", async () => {
    simulator.mode = "reject";
    const sale = await sell(2);
    await fiscal.processDue();
    simulator.mode = "ok";
    const refunded = await client.post(`/sales/${sale.id}/refund`, { lines: [{ saleLineId: sale.lines[0]!.id, quantity: 1, restock: true }], reason: "Wrong item", payments: [{ method: "cash", amount: 2_300 }] });
    expect(refunded.status).toBe(200);
    const reference = refunded.body.refunds[0].number;
    await fiscal.processDue();
    expect(sent(reference)).toBe(0);
    expect((await client.post(`/fiscal/${(await docOf(sale.id)).id}/retry`)).status).toBe(200);
    await fiscal.processDue();
    await fiscal.processDue();
    const after = await load(sale.id);
    expect(after.refunds[0]!.fiscal).toMatchObject({ state: "issued" });
    expect(simulator.requests.find((r) => r.reference === reference)).toMatchObject({ kind: "credit_note", original: { irn: after.fiscal!.irn }, payload: { net: 2_000, tax: 300, total: 2_300, reason: "Wrong item" } });
  });

  it("cancels the invoice when a sale is voided", async () => {
    const sale = await sell();
    await fiscal.processDue();
    const voided = await client.post(`/sales/${sale.id}/void`, { reason: "Rang up twice" });
    expect(voided.status).toBe(200);
    await fiscal.processDue();
    const after = await load(sale.id);
    expect(after.refunds[0]!.fiscal).toMatchObject({ state: "issued", irn: after.fiscal!.irn });
    expect(simulator.requests.at(-1)).toMatchObject({ kind: "cancellation", original: { irn: after.fiscal!.irn } });
  });

  it("locks issued documents in the database", async () => {
    const sale = await sell();
    const doc = await docOf(sale.id);
    await expect(prisma.fiscalDocument.update({ where: { id: doc.id }, data: { total: 1 } })).rejects.toThrow();
    await fiscal.processDue();
    await expect(prisma.fiscalDocument.update({ where: { id: doc.id }, data: { irn: "changed-irn" } })).rejects.toThrow();
    await expect(prisma.fiscalDocument.delete({ where: { id: doc.id } })).rejects.toThrow();
  });

  it("needs the fiscal permission", async () => {
    const plain = new Client(app);
    await plain.post("/auth/login", { email: "plain@example.com", password: PASSWORD });
    expect((await plain.get("/fiscal")).status).toBe(403);
    expect((await plain.post(`/fiscal/${randomUUID()}/retry`)).status).toBe(403);
  });

  it("refuses the simulator in production", () => {
    const production = {
      ...process.env,
      NODE_ENV: "production",
      WEB_ORIGIN: "https://gym.example",
      DATABASE_URL: "postgresql://app:long-enough-password-1@127.0.0.1/gym",
      DATA_ENCRYPTION_KEY: Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString("base64"),
    };
    expect(() => parseEnv({ ...production, FISCAL_PROVIDER: "simulator" })).toThrow(/FISCAL_PROVIDER/);
    expect(parseEnv({ ...production, FISCAL_PROVIDER: "none" }).FISCAL_PROVIDER).toBe("none");
  });
});

describe("without a fiscal provider", () => {
  it("queues nothing", async () => {
    const { app, prisma } = await createApp();
    const before = await prisma.fiscalDocument.count();
    const client = new Client(app);
    await client.post("/auth/login", { email: "fiscal@example.com", password: PASSWORD });
    const product = await prisma.product.findFirstOrThrow({ where: { name: "Fiscal water" } });
    const res = await client.post("/sales", { clientRef: randomUUID(), lines: [{ kind: "product", productId: product.id, quantity: 1 }], payments: [{ method: "cash", amount: 2_300 }] });
    expect(res.status).toBe(201);
    expect(res.body.fiscal).toBeNull();
    expect(await prisma.fiscalDocument.count()).toBe(before);
    await app.close();
  });
});
