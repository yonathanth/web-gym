import { randomUUID } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import type { INestApplication } from "@nestjs/common";
import { addDays, businessToday, type CheckInReport, type DailyReport, type Dashboard, type MembershipReport, type SalesReport, type VatReport } from "@gym/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole, setCheckIn } from "./helpers.js";

const PASSWORD = "Strong-Report-Pass-63";
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function unzip(buf: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extra = buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 30, at + 30 + nameLen).toString("utf8");
    const start = at + 30 + nameLen + extra;
    files.set(name, inflateRawSync(buf.subarray(start, start + size)).toString("utf8"));
    at = start + size;
  }
  return files;
}

describe("analytics and reports", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let analyst: Client;
  let desk: Client;
  let analystId = "";
  const today = businessToday();

  const download = (client: Client, path: string) =>
    request(app.getHttpServer())
      .get(`/api${path}`)
      .set("X-Forwarded-For", client.ip)
      .set("Cookie", [...client.cookies].map(([k, v]) => `${k}=${v}`).join("; "))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await setCheckIn(app, true);
    await ensureRole(prisma, "Analyst", ["dashboard.view", "analytics.view", "reports.export", "finance.view", "members.view", "inventory.view", "catalog.manage", "catalog.view", "members.manage"]);
    await ensureRole(prisma, "Desk only", ["dashboard.view", "sales.create"]);
    analystId = (await createUser(prisma, { email: "analyst@example.com", fullName: "Selam Bekele", password: PASSWORD, roleNames: ["Analyst"] })).id;
    await createUser(prisma, { email: "desk-only@example.com", fullName: "Abebe Kebede", password: PASSWORD, roleNames: ["Desk only"] });
    analyst = new Client(app);
    desk = new Client(app);
    expect((await analyst.post("/auth/login", { email: "analyst@example.com", password: PASSWORD })).status).toBe(200);
    expect((await desk.post("/auth/login", { email: "desk-only@example.com", password: PASSWORD })).status).toBe(200);

    const category = await prisma.productCategory.create({ data: { name: "Report drinks" } });
    const water = (await analyst.post("/catalog/products", { name: "Report water", sellPrice: 2_300, categoryId: category.id })).body;
    const pass = (await analyst.post("/catalog/pass-types", { name: "Report gym day", area: "gym", price: 50_000 })).body;
    const plan = (await analyst.post("/catalog/plans", { name: "Report monthly", kind: "single", durationValue: 1, durationUnit: "month", price: 250_000, access: ["gym"] })).body;
    const member = (await analyst.post("/members", { fullName: "Report Member" })).body;
    const soon = (await analyst.post("/members", { fullName: "Expiring Member", phone: "0911000000" })).body;
    const renewed = (await analyst.post("/members", { fullName: "Renewed Member" })).body;

    const session = await prisma.cashSession.create({
      data: { userId: analystId, businessDate: d("2025-03-29"), openingFloat: 0, closedAt: d("2025-03-29"), closedById: analystId, expectedCash: 4_600, countedCash: 4_600, variance: 0 },
    });
    const sale = (businessDate: string, lines: object[], payments: object[], totals: { subtotal: number; tax: number; total: number }) =>
      prisma.sale.create({
        data: {
          clientRef: randomUUID(),
          businessDate: d(businessDate),
          cashierId: analystId,
          sessionId: session.id,
          subtotal: totals.subtotal,
          discount: 0,
          tax: totals.tax,
          total: totals.total,
          lines: { create: lines as never },
          payments: { create: payments as never },
        },
        include: { lines: true },
      });
    const waterLine = (lineNo: number, qty: number, cost: number) => ({
      lineNo, kind: "product", productId: water.id, description: "Report water", quantity: qty, unitPrice: 2_300, discount: 0,
      taxRateBp: 1500, priceIncludesTax: true, net: 2_000 * qty, tax: 300 * qty, total: 2_300 * qty, costTotal: BigInt(cost),
    });
    await sale("2025-03-29", [waterLine(1, 2, 2_000)], [{ method: "cash", amount: 4_600, sessionId: session.id, businessDate: d("2025-03-29") }], { subtotal: 4_600, tax: 600, total: 4_600 });
    const b = await sale(
      "2025-03-31",
      [
        waterLine(1, 1, 1_000),
        { lineNo: 2, kind: "day_pass", passProductId: pass.id, description: "Report gym day", quantity: 1, unitPrice: 50_000, discount: 0, taxRateBp: 1500, priceIncludesTax: true, net: 43_478, tax: 6_522, total: 50_000 },
      ],
      [{ method: "telebirr", amount: 52_300, reference: "TB-REPORT-1", businessDate: d("2025-03-31") }],
      { subtotal: 52_300, tax: 6_822, total: 52_300 },
    );
    await prisma.refund.create({
      data: {
        saleId: b.id, kind: "refund", businessDate: d("2025-04-01"), reason: "Returned bottle", net: 2_000, tax: 300, total: 2_300, costTotal: 1_000n, createdById: analystId,
        lines: { create: [{ saleLineId: b.lines.find((l) => l.lineNo === 1)!.id, quantity: 1, net: 2_000, tax: 300, total: 2_300, costTotal: 1_000n, restocked: true }] },
        payments: { create: [{ method: "telebirr", amount: -2_300, reference: "TB-REPORT-R", businessDate: d("2025-04-01") }] },
      },
    });
    await prisma.expense.create({ data: { businessDate: d("2025-04-01"), category: "cleaning", description: "Mops", amount: 5_000, method: "bank", reference: "BANK-1", createdById: analystId } });
    await prisma.checkIn.create({ data: { at: new Date("2025-03-31T07:30:00Z"), businessDate: d("2025-03-31"), area: "gym", allowed: true, method: "search", memberId: member.id } });
    await prisma.checkIn.create({ data: { at: new Date("2025-03-31T07:40:00Z"), businessDate: d("2025-03-31"), area: "gym", allowed: false, reason: "expired", method: "search", memberId: member.id } });

    const membership = (ownerId: string, start: string, end: string) =>
      prisma.membership.create({
        data: { planId: plan.id, ownerId, state: "active", planName: "Report monthly", kind: "single", maxMembers: 1, access: ["gym"], price: 250_000, maxFreezeDays: 0, startDate: d(start), endDate: d(end), activatedAt: d(start) },
      });
    await membership(member.id, "2025-03-01", "2025-03-30");
    await membership(soon.id, addDays(today, -20), addDays(today, 3));
    await membership(renewed.id, addDays(today, -20), addDays(today, 3));
    await membership(renewed.id, addDays(today, 4), addDays(today, 33));
  });

  afterAll(() => app.close());

  const range = "from=2025-03-29&to=2025-04-01";

  it("adds up a range to the santim", async () => {
    const res = await analyst.get(`/analytics/sales?${range}&groupBy=week`);
    expect(res.status).toBe(200);
    const r = res.body as SalesReport;
    expect(r.totals).toEqual({ saleCount: 2, gross: 56_900, discount: 0, sales: 56_900, refunds: 2_300, net: 54_600, tax: 7_122, netExTax: 47_478, cost: 2_000, grossProfit: 45_478 });
    expect(r.expenses).toBe(5_000);
    expect(r.series.map((p) => [p.period, p.net])).toEqual([["2025-03-24", 4_600], ["2025-03-31", 50_000]]);
    expect(r.byMethod).toMatchObject({ cash: 4_600, telebirr: 50_000, bank: 0 });
    expect(r.byCategory.map((c) => [c.label, c.quantity, c.total, c.cost])).toEqual([["Day passes", 1, 50_000, 0], ["Report drinks", 2, 4_600, 2_000]]);
    expect(r.byStaff).toEqual([{ user: { id: analystId, fullName: "Selam Bekele" }, saleCount: 2, sales: 56_900, refunds: 2_300, net: 54_600 }]);
    expect(r.topProducts[0]).toMatchObject({ name: "Report water", quantity: 2, net: 4_000, cost: 2_000, margin: 2_000 });

    const monthly = (await analyst.get(`/analytics/sales?${range}&groupBy=month`)).body as SalesReport;
    expect(monthly.series.map((p) => [p.period, p.net, p.tax])).toEqual([["2025-03-01", 56_900, 7_422], ["2025-04-01", -2_300, -300]]);
  });

  it("gives daily rows that sum to the totals, with VAT by rate", async () => {
    const daily = (await analyst.get(`/analytics/daily?${range}`)).body as DailyReport;
    expect(daily.rows.map((r) => r.date)).toEqual(["2025-03-29", "2025-03-30", "2025-03-31", "2025-04-01"]);
    expect(daily.rows.map((r) => r.net)).toEqual([4_600, 0, 52_300, -2_300]);
    expect(daily.totals).toMatchObject({ net: 54_600, tax: 7_122, expenses: 5_000, payments: { cash: 4_600, telebirr: 50_000 } });
    const vat = (await analyst.get(`/analytics/vat?${range}`)).body as VatReport;
    expect(vat.byRate).toEqual([{ rateBp: 1500, net: 47_478, tax: 7_122, total: 54_600 }]);
  });

  it("matches the payment ledger for any range, including today", async () => {
    for (const [from, to] of [[today, today], [addDays(today, -400), today], ["2025-03-30", "2025-03-31"]] as const) {
      const r = (await analyst.get(`/analytics/sales?from=${from}&to=${to}&groupBy=month`)).body as SalesReport;
      const [ledger] = await prisma.$queryRaw<{ paid: bigint; tax: bigint }[]>`
        SELECT (SELECT coalesce(sum(amount), 0) FROM payments WHERE business_date BETWEEN ${from}::date AND ${to}::date)::bigint AS paid,
          ((SELECT coalesce(sum(tax), 0) FROM sales WHERE business_date BETWEEN ${from}::date AND ${to}::date)
            - (SELECT coalesce(sum(tax), 0) FROM refunds WHERE business_date BETWEEN ${from}::date AND ${to}::date))::bigint AS tax`;
      const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
      expect(r.totals.net).toBe(Number(ledger!.paid));
      expect(r.totals.tax).toBe(Number(ledger!.tax));
      expect(sum(r.series.map((p) => p.net))).toBe(r.totals.net);
      expect(sum(Object.values(r.byMethod))).toBe(r.totals.net);
      expect(sum(r.byCategory.map((c) => c.total))).toBe(r.totals.net);
      expect(sum(r.byCategory.map((c) => c.tax))).toBe(r.totals.tax);
      expect(sum(r.byCategory.map((c) => c.cost))).toBe(r.totals.cost);
      expect(sum(r.byStaff.map((s) => s.net))).toBe(r.totals.net);
      const vat = (await analyst.get(`/analytics/vat?from=${from}&to=${to}`)).body as VatReport;
      expect(vat.totals).toEqual({ net: r.totals.netExTax, tax: r.totals.tax, total: r.totals.net });
    }
  });

  it("reports membership churn and who is about to expire", async () => {
    const r = (await analyst.get(`/analytics/memberships?${range}`)).body as MembershipReport;
    expect(r).toMatchObject({ activeAtStart: 1, sold: 0, expired: 1, churned: 1, churnRate: 1 });
    const now = (await analyst.get(`/analytics/memberships?from=${today}&to=${today}&expiringDays=7`)).body as MembershipReport;
    const names = now.expiring.map((e) => e.owner.fullName);
    expect(names).toContain("Expiring Member");
    expect(names).not.toContain("Renewed Member");
    expect(now.expiring.find((e) => e.owner.fullName === "Expiring Member")).toMatchObject({ daysLeft: 3, owner: { phone: "0911000000" } });
    expect(now.newMembers + now.renewals).toBe(now.sold);
  });

  it("builds the check-in heatmap in Addis Ababa time", async () => {
    const r = (await analyst.get(`/analytics/check-ins?${range}`)).body as CheckInReport;
    expect(r).toMatchObject({ allowed: 1, denied: 1, uniqueMembers: 1, byArea: { gym: 1, spa: 0 } });
    expect(r.cells).toEqual([{ weekday: 1, hour: 10, count: 1 }]);
  });

  it("rejects bad ranges", async () => {
    expect((await analyst.get("/analytics/sales?from=2025-04-02&to=2025-04-01")).status).toBe(400);
    expect((await analyst.get("/analytics/daily?from=2020-01-01&to=2025-01-01")).status).toBe(400);
    expect((await analyst.get("/analytics/vat?from=nope&to=2025-01-01")).status).toBe(400);
  });

  it("shows each dashboard section only to those allowed to see it", async () => {
    const full = (await analyst.get("/analytics/dashboard")).body as Dashboard;
    expect(full.money).not.toBeNull();
    expect(full.members?.expiringWeek).toBeGreaterThanOrEqual(1);
    expect(full.stock).not.toBeNull();
    expect(full.cash).toBeNull();
    expect(full.money!.last14).toHaveLength(14);

    const limited = await desk.get("/analytics/dashboard");
    expect(limited.status).toBe(200);
    expect(limited.body).toMatchObject({ money: null, members: null, stock: null, cash: null });
    expect((await desk.get(`/analytics/sales?${range}`)).status).toBe(403);
  });

  it("exports reports as Excel files and audits it", async () => {
    const res = await download(analyst, `/exports/reports/daily?${range}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml");
    expect(res.headers["content-disposition"]).toContain("daily-2025-03-29-to-2025-04-01.xlsx");
    const files = unzip(res.body as Buffer);
    expect([...files.keys()]).toContain("xl/workbook.xml");
    const sheet = files.get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain("Daily sales report");
    expect(sheet).toContain("<v>546</v>");

    for (const name of ["vat", "products", "categories", "staff", "expenses", "memberships"]) {
      expect((await download(analyst, `/exports/reports/${name}?${range}`)).status).toBe(200);
    }
    expect((await download(analyst, `/exports/reports/secrets?${range}`)).status).toBe(400);
    const audit = await prisma.auditLog.findFirst({ where: { action: "export.report", actorId: analystId }, orderBy: { id: "desc" } });
    expect(audit?.after).toMatchObject({ report: "memberships", from: "2025-03-29", to: "2025-04-01" });
  });

  it("keeps member exports behind their own permission", async () => {
    expect((await download(analyst, "/exports/members")).status).toBe(403);
    expect((await download(desk, `/exports/reports/daily?${range}`)).status).toBe(403);
    await ensureRole(prisma, "Member exporter", ["members.export"]);
    await createUser(prisma, { email: "exporter@example.com", password: PASSWORD, roleNames: ["Member exporter"] });
    const exporter = new Client(app);
    expect((await exporter.post("/auth/login", { email: "exporter@example.com", password: PASSWORD })).status).toBe(200);
    const res = await download(exporter, "/exports/members");
    expect(res.status).toBe(200);
    expect(unzip(res.body as Buffer).get("xl/worksheets/sheet1.xml")).toContain("Expiring Member");
    expect(await prisma.auditLog.count({ where: { action: "export.members" } })).toBeGreaterThanOrEqual(1);
  });
});
