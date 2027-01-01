import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { addDays, businessToday, type DailyReport, type Dashboard, type MemberDetail, type SaleDetail, type SalesReport, type VatReport } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole } from "./helpers.js";

const PASSWORD = "Strong-Import-Pass-61";
const QR = "https://eirmsportal.mor.gov.et/public/invoice?t=";

describe("linking SantimPay invoices and importing past members", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let manager: Client;
  let desk: Client;
  let water: string;
  let monthly: string;

  const signIn = async (name: string, permissions: string[]) => {
    await ensureRole(prisma, name, permissions);
    const email = `${name.toLowerCase()}@links.example.com`;
    await createUser(prisma, { email, password: PASSWORD, roleNames: [name] });
    const client = new Client(app);
    expect((await client.post("/auth/login", { email, password: PASSWORD })).status).toBe(200);
    return client;
  };

  beforeAll(async () => {
    process.env.FISCAL_PROVIDER = "manual";
    ({ app, prisma } = await createApp());
    manager = await signIn("Linker", ["sales.create", "sales.view", "sales.view_all", "sales.refund", "cash.operate", "catalog.manage", "inventory.receive", "fiscal.manage", "members.view", "members.manage", "settings.manage", "dashboard.view", "analytics.view", "finance.view"]);
    desk = await signIn("Seller", ["sales.create", "sales.view", "cash.operate", "members.view", "members.manage"]);
    water = (await manager.post("/catalog/products", { name: "Link water", sellPrice: 1_150 })).body.id;
    expect((await manager.post("/inventory/receipts", { lines: [{ productId: water, quantity: 100, unitCost: 500 }] })).status).toBe(201);
    const plan = await manager.post("/catalog/plans", { name: "Import monthly", kind: "single", durationValue: 1, durationUnit: "month", price: 200_000, access: ["gym"] });
    expect(plan.status).toBe(201);
    monthly = plan.body.id;
    for (const c of [manager, desk]) expect((await c.post("/drawers/open", { openingFloat: 0 })).status).toBe(201);
  });

  afterAll(async () => {
    delete process.env.FISCAL_PROVIDER;
    await app.close();
  });

  const sell = async (client: Client): Promise<SaleDetail> => {
    const res = await client.post("/sales", { clientRef: randomUUID(), lines: [{ kind: "product", productId: water, quantity: 1 }], payments: [{ method: "cash", amount: 1_150 }] });
    expect(res.status).toBe(201);
    return res.body;
  };

  describe("links", () => {
    it("waits for the invoice and then points the sale at it", async () => {
      const sale = await sell(desk);
      expect(sale.fiscal).toMatchObject({ manual: true, state: "pending", invoiceNumber: null });
      expect((await manager.get("/fiscal/summary")).body).toMatchObject({ provider: "manual", manual: true, waiting: 1 });
      const irn = "A1".repeat(32);
      const linked = await desk.post(`/fiscal/${sale.fiscal!.id}/link`, { invoiceNumber: "101", irn, qr: `${QR}one`, total: 1_150 });
      expect(linked.status).toBe(200);
      const after: SaleDetail = (await desk.get(`/sales/${sale.id}`)).body;
      expect(after.fiscal).toMatchObject({ state: "issued", invoiceNumber: "101", irn: irn.toLowerCase(), verifyUrl: `${QR}one`, rrnPending: false });
      expect((await manager.get("/fiscal/summary")).body.waiting).toBe(0);
    });

    it("refuses a wrong amount, a used invoice and a foreign QR code", async () => {
      const { fiscal } = await sell(desk);
      const link = (body: object) => desk.post(`/fiscal/${fiscal!.id}/link`, body);
      expect((await link({ invoiceNumber: "102", total: 1_000 })).body.code).toBe("total_mismatch");
      expect((await link({ invoiceNumber: "101" })).body.code).toBe("already_linked");
      expect((await link({ invoiceNumber: "102", qr: `${QR}one` })).body.code).toBe("already_linked");
      expect((await link({ invoiceNumber: "102", qr: "https://example.com/" })).status).toBe(400);
      expect((await link({ invoiceNumber: "102", irn: "short" })).status).toBe(400);
      expect((await link({ invoiceNumber: "102" })).status).toBe(200);
    });

    it("links a page of the paper invoice book by its number alone", async () => {
      const link = async (body: object) => desk.post(`/fiscal/${(await sell(desk)).fiscal!.id}/link`, { paper: true, ...body });
      expect((await link({ invoiceNumber: " FS No. 0101 " })).body).toMatchObject({ state: "issued", invoiceNumber: "FS-101", irn: null });
      expect((await link({ invoiceNumber: "101" })).body).toMatchObject({ code: "page_used" });
      expect((await link({ invoiceNumber: "101", shared: true })).body.invoiceNumber).toBe("FS-101");
      expect((await link({ invoiceNumber: "12a" })).body.message).toContain("number printed on the page");
      const electronic = await sell(desk);
      expect((await desk.post(`/fiscal/${electronic.fiscal!.id}/link`, { invoiceNumber: "FS-500" })).status).toBe(400);
    });

    it("lets only a manager touch other people's sales or correct a link", async () => {
      const mine = await sell(desk);
      const theirs = await sell(manager);
      expect((await desk.post(`/fiscal/${theirs.fiscal!.id}/link`, { invoiceNumber: "103" })).status).toBe(404);
      expect((await desk.post(`/fiscal/${mine.fiscal!.id}/link`, { invoiceNumber: "104" })).status).toBe(200);
      expect((await desk.post(`/fiscal/${mine.fiscal!.id}/link`, { invoiceNumber: "105" })).status).toBe(403);
      expect((await desk.post(`/fiscal/${mine.fiscal!.id}/unlink`)).status).toBe(403);
      expect((await manager.post(`/fiscal/${mine.fiscal!.id}/link`, { invoiceNumber: "105" })).body.invoiceNumber).toBe("105");
      expect((await manager.post(`/fiscal/${mine.fiscal!.id}/unlink`)).body).toMatchObject({ state: "pending", invoiceNumber: null });
      expect((await manager.post(`/fiscal/${theirs.fiscal!.id}/link`, { invoiceNumber: "105" })).status).toBe(200);
      const trail = await prisma.auditLog.findMany({ where: { entityId: mine.fiscal!.id, action: { startsWith: "fiscal." } } });
      expect(trail.map((a) => a.action).sort()).toEqual(["fiscal.link", "fiscal.link", "fiscal.unlink"]);
    });

    it("keeps a separate link for a refund's credit note", async () => {
      const sale = await sell(manager);
      const refund = await manager.post(`/sales/${sale.id}/refund`, { clientRef: randomUUID(), reason: "Returned it", lines: [{ saleLineId: sale.lines[0]!.id, quantity: 1 }], payments: [{ method: "cash", amount: 1_150 }] });
      expect(refund.status).toBeLessThan(300);
      const after: SaleDetail = (await manager.get(`/sales/${sale.id}`)).body;
      const note = after.refunds[0]!.fiscal!;
      expect(note).toMatchObject({ manual: true, state: "pending" });
      expect((await manager.post(`/fiscal/${note.id}/link`, { invoiceNumber: "7" })).status).toBe(200);
    });

    it("still protects what was sold", async () => {
      const sale = await sell(manager);
      await expect(prisma.fiscalDocument.update({ where: { id: sale.fiscal!.id }, data: { total: 1 } })).rejects.toThrow();
      await expect(prisma.fiscalDocument.delete({ where: { id: sale.fiscal!.id } })).rejects.toThrow();
      await expect(prisma.fiscalDocument.update({ where: { id: sale.fiscal!.id }, data: { state: "issued", issuedAt: new Date() } })).rejects.toThrow();
    });
  });

  describe("imports", () => {
    const today = businessToday();
    const file = (rows: object[], extra: object = {}) => ({ fileName: "old members.xlsx", dateFormat: "dmy", plans: { "monthly men": monthly }, rows: rows.map((r, i) => ({ row: i + 2, ...r })), ...extra });
    const find = async (name: string): Promise<MemberDetail> => {
      const [m] = (await manager.get(`/members?search=${encodeURIComponent(name)}`)).body;
      return (await manager.get(`/members/${m.id}`)).body;
    };
    const rows = [
      { fullName: "Abel Past", phone: "911000001", registeredOn: "05/03/2025", service: "Monthly  Men", startDate: "05/03/2025", invoiceNumber: "P-001", amount: "1,800" },
      { fullName: "Abel Past", phone: "0911000001", service: "monthly men", startDate: addDays(today, -3), invoiceNumber: "P-002", amount: "2000" },
      { fullName: "Sara Past", phone: "0911000002", registeredOn: "10/01/2025", invoiceNumber: "P-003", invoiceDate: "11/01/2025", service: "Old promo", amount: "500" },
    ];

    it("checks the file without saving anything", async () => {
      const before = await prisma.member.count();
      const res = await manager.post("/imports/members/preview", file([...rows, { fullName: "Bad Date", startDate: "31/02/2025" }, { fullName: "Future", registeredOn: addDays(today, 5) }, { fullName: "Odd Phone", phone: "12", registeredOn: "01/01/2025" }]));
      expect(res.status).toBe(200);
      expect(res.body.summary).toMatchObject({ newMembers: 3, memberships: 2, activeMemberships: 1, invoices: 3, invoiceTotal: 430_000, firstDate: "2025-01-01" });
      expect(res.body.errors.map((e: { row: number }) => e.row)).toEqual([5, 6]);
      expect(res.body.warnings).toHaveLength(1);
      expect(await prisma.member.count()).toBe(before);
    });

    it("keeps real dates and payments without creating sales", async () => {
      const sales = await prisma.sale.count();
      const res = await manager.post("/imports/members", file(rows));
      expect(res.status).toBe(201);
      const abel = await find("Abel Past");
      expect(abel).toMatchObject({ phone: "0911000001", status: "active" });
      expect(abel.createdAt.slice(0, 10)).toBe("2025-03-05");
      expect(abel.memberships.map((m) => [m.startDate, m.endDate, m.status, m.price])).toEqual([
        [addDays(today, -3), expect.any(String), "active", 200_000],
        ["2025-03-05", "2025-04-04", "expired", 180_000],
      ]);
      expect(abel.pastInvoices.map((i) => i.number)).toEqual(["P-002", "P-001"]);
      const sara = await find("Sara Past");
      expect(sara.memberships).toHaveLength(0);
      expect(sara.pastInvoices[0]).toMatchObject({ number: "P-003", date: "2025-01-11", service: "Old promo", amount: 50_000 });
      expect(await prisma.sale.count()).toBe(sales);
      expect((await manager.get("/past-invoices")).body).toMatchObject({ count: 3, total: 430_000 });
      expect((await manager.get("/past-invoices?search=p-003")).body.count).toBe(1);
    });

    it("warns when a page was already used by an imported payment", async () => {
      await manager.post("/imports/members", file([{ fullName: "Page Owner", registeredOn: "01/02/2023", invoiceNumber: "777", amount: "10" }]));
      const { fiscal } = await sell(desk);
      const res = await desk.post(`/fiscal/${fiscal!.id}/link`, { paper: true, invoiceNumber: "777" });
      expect(res.body).toMatchObject({ code: "page_used", message: expect.stringContaining("Page Owner") });
    });

    it("counts past payments as income on their day, apart from sales and VAT", async () => {
      const report: SalesReport = (await manager.get("/analytics/sales?from=2025-01-01&to=2025-03-31&groupBy=month")).body;
      expect(report.past).toMatchObject({ count: 2, total: 230_000 });
      expect(report.past.byService).toEqual([{ service: "Import monthly", count: 1, total: 180_000 }, { service: "Old promo", count: 1, total: 50_000 }]);
      expect(report.series.map((p) => [p.period, p.past, p.net])).toEqual([["2025-01-01", 50_000, 0], ["2025-02-01", 0, 0], ["2025-03-01", 180_000, 0]]);
      expect(report.totals).toMatchObject({ net: 0, tax: 0, saleCount: 0 });
      const daily: DailyReport = (await manager.get("/analytics/daily?from=2025-03-01&to=2025-03-31")).body;
      expect(daily.totals.past).toBe(180_000);
      expect(daily.rows.find((r) => r.date === "2025-03-05")!.past).toBe(180_000);
      const vat: VatReport = (await manager.get("/analytics/vat?from=2025-01-01&to=2025-03-31")).body;
      expect(vat.totals.total).toBe(0);
      const dash: Dashboard = (await manager.get("/analytics/dashboard")).body;
      expect(dash.money!.last14.find((d) => d.date === addDays(today, -3))!.past).toBe(200_000);
      expect(dash.money!.today.past).toBe(0);
    });

    it("keeps payments that have no invoice number, once each", async () => {
      const body = file([
        { fullName: "Nunu Cash", registeredOn: "02/04/2024", service: "monthly men", amount: "1500" },
        { fullName: "Nunu Cash", registeredOn: "02/04/2024", invoiceDate: "09/05/2024", service: "Locker", amount: "300" },
        { fullName: "Free Guest", registeredOn: "02/04/2024" },
      ]);
      const res = await manager.post("/imports/members", body);
      expect(res.body.summary).toMatchObject({ newMembers: 2, invoices: 2, invoiceTotal: 180_000 });
      expect((await find("Nunu Cash")).pastInvoices).toMatchObject([{ number: null, date: "2024-05-09", amount: 30_000 }, { number: null, date: "2024-04-02", amount: 150_000 }]);
      expect((await manager.post("/imports/members/preview", file([body.rows[1]!]))).body.errors).toHaveLength(1);
      const total = async () => ((await manager.get("/analytics/sales?from=2024-04-01&to=2024-05-31&groupBy=month")).body as SalesReport).past.total;
      expect(await total()).toBe(180_000);
      expect((await manager.post(`/imports/members/${res.body.id}/undo`)).status).toBe(200);
      expect(await total()).toBe(0);
    });

    it("refuses the same file twice", async () => {
      const again = await manager.post("/imports/members", file(rows));
      expect(again.body.code).toBe("invalid_rows");
    });

    it("adds to a person who is already there, and can skip bad rows", async () => {
      const row = { fullName: "sara past", phone: "+251911000002", registeredOn: "01/06/2025", invoiceNumber: "P-009", amount: "100" };
      const body = file([row, { fullName: "No date" }]);
      expect((await manager.post("/imports/members", body)).status).toBe(400);
      const res = await manager.post("/imports/members", { ...body, skipInvalid: true });
      expect(res.body.summary).toMatchObject({ newMembers: 0, existingMembers: 1, invoices: 1 });
      expect((await manager.post(`/imports/members/${res.body.id}/undo`)).status).toBe(200);
      expect((await find("Sara Past")).pastInvoices).toHaveLength(1);
    });

    it("can be removed until someone uses it", async () => {
      const one = (await manager.post("/imports/members", file([{ fullName: "Undo Me", registeredOn: "01/01/2025", service: "monthly men", invoiceNumber: "U-1" }]))).body;
      expect((await manager.post(`/imports/members/${one.id}/undo`)).body.undoneAt).toBeTruthy();
      expect((await manager.get("/members?search=Undo Me")).body).toHaveLength(0);
      expect((await manager.post(`/imports/members/${one.id}/undo`)).status).toBe(400);

      const used = (await manager.post("/imports/members", file([{ fullName: "Used Already", registeredOn: "01/01/2025" }]))).body;
      const member = await find("Used Already");
      expect((await manager.post("/memberships", { planId: monthly, ownerId: member.id, memberIds: [], startDate: today })).status).toBe(201);
      const undo = await manager.post(`/imports/members/${used.id}/undo`);
      expect(undo.status).toBe(409);
      expect((await find("Used Already")).id).toBe(member.id);
    });

    it("takes a large file and needs the settings permission", async () => {
      const many = Array.from({ length: 1500 }, (_, i) => ({ fullName: `Bulk Person ${i}`, phone: `09220${String(i).padStart(5, "0")}`, registeredOn: "15/02/2025", service: "monthly men", invoiceNumber: `B-${i}`, amount: "2000" }));
      expect((await manager.post("/imports/members", file(many))).body.summary).toMatchObject({ newMembers: 1500, memberships: 1500, invoices: 1500 });
      expect((await desk.post("/imports/members/preview", file(rows))).status).toBe(403);
      expect((await desk.get("/past-invoices")).status).toBe(403);
    });
  });
});
