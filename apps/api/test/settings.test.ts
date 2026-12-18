import type { INestApplication } from "@nestjs/common";
import { DEFAULT_SECURITY_SETTINGS, type AllSettings, type AppSettings } from "@gym/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole, signInWithMfa } from "./helpers.js";

const PASSWORD = "Strong-Settings-Pass-71";

describe("settings and admin tools", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Client;
  let original: AllSettings;

  const login = async (email: string, password = PASSWORD) => {
    const c = new Client(app);
    const res = await c.post("/auth/login", { email, password });
    return { c, res };
  };

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await ensureRole(prisma, "Settings admin", ["settings.manage", "audit.view", "catalog.manage", "catalog.view"]);
    await ensureRole(prisma, "Plain staff", ["dashboard.view"]);
    await ensureRole(prisma, "Door staff", ["checkin.operate", "members.view", "analytics.view"]);
    await createUser(prisma, { email: "door-staff@example.com", fullName: "Kidist Haile", password: PASSWORD, roleNames: ["Door staff"] });
    await createUser(prisma, { email: "settings-admin@example.com", fullName: "Meron Tadesse", password: PASSWORD, roleNames: ["Settings admin"] });
    ({ client: admin } = await signInWithMfa(app, "settings-admin@example.com", PASSWORD));
    original = (await admin.get("/settings")).body;
  });

  afterAll(async () => {
    await prisma.setting.deleteMany({ where: { key: { in: ["security.policy", "tax.default_vat_bp", "business.details", "receipt.settings", "app.features"] } } });
    await prisma.setting.update({ where: { key: "business.name" }, data: { value: original.business.name } });
    await prisma.setting.update({ where: { key: "theme.color" }, data: { value: original.theme.color } });
    await prisma.setting.update({ where: { key: "finance.approval_threshold" }, data: { value: original.money.approvalThreshold } });
    await app.close();
  });

  const put = (section: string, body: unknown) => admin.put(`/settings/${section}`, body);

  it("keeps settings for people with settings.manage", async () => {
    await createUser(prisma, { email: "plain-staff@example.com", password: PASSWORD, roleNames: ["Plain staff"] });
    const { c } = await login("plain-staff@example.com");
    expect((await c.get("/settings")).status).toBe(403);
    expect((await c.put("/settings/theme", { color: "#ff0000" })).status).toBe(403);
    const app = (await c.get("/settings/app")).body as AppSettings;
    expect(app.passwordMinLength).toBe(12);
    expect(original.security).toEqual(DEFAULT_SECURITY_SETTINGS);
  });

  it("validates and saves business details, and audits the change", async () => {
    expect((await put("business", { name: "Lift House", tin: "12345" })).status).toBe(400);
    expect((await put("bogus", {})).status).toBe(400);
    const res = await put("business", { name: "Lift House", legalName: "Lift House PLC", tin: "0012345678", address: "Bole, Addis Ababa", email: "" });
    expect(res.status).toBe(200);
    expect(res.body.business).toMatchObject({ name: "Lift House", tin: "0012345678", email: null, phone: null });
    expect((await request(app.getHttpServer()).get("/api/settings/public")).body.businessName).toBe("Lift House");
    const audit = await prisma.auditLog.findFirst({ where: { action: "settings.business" }, orderBy: { id: "desc" } });
    expect(audit?.before).toMatchObject({ name: original.business.name });
    expect(audit?.after).toMatchObject({ name: "Lift House" });
  });

  it("changes the theme for everyone", async () => {
    expect((await put("theme", { color: "blue" })).status).toBe(400);
    expect((await put("theme", { color: "#1D4ED8" })).body.theme.color).toBe("#1d4ed8");
    expect((await request(app.getHttpServer()).get("/api/settings/public")).body.themeColor).toBe("#1d4ed8");
  });

  it("uses the default VAT rate for new catalog items", async () => {
    expect((await put("money", { defaultVatBp: 0, approvalThreshold: 50_000 })).status).toBe(200);
    const product = await admin.post("/catalog/products", { name: "Zero VAT towel", sellPrice: 10_000 });
    expect(product.body.taxRateBp).toBe(0);
    const explicit = await admin.post("/catalog/products", { name: "Taxed towel", sellPrice: 10_000, taxRateBp: 1500 });
    expect(explicit.body.taxRateBp).toBe(1500);
    expect(((await admin.get("/settings/app")).body as AppSettings).approvalThreshold).toBe(50_000);
  });

  it("only lets the security policy get stricter", async () => {
    for (const bad of [{ sessionIdleMinutes: 60 }, { sessionMaxHours: 24 }, { lockoutThreshold: 10 }, { passwordMinLength: 8 }]) {
      expect((await put("security", { ...DEFAULT_SECURITY_SETTINGS, ...bad })).status).toBe(400);
    }
    expect((await put("security", { ...DEFAULT_SECURITY_SETTINGS, passwordMinLength: 16, lockoutThreshold: 3 })).status).toBe(200);
  });

  it("applies the password length and lockout settings", async () => {
    await createUser(prisma, { email: "policy-user@example.com", fullName: "Policy User", password: PASSWORD, roleNames: ["Plain staff"] });
    const { c } = await login("policy-user@example.com");
    const short = await c.post("/auth/password", { currentPassword: PASSWORD, newPassword: "Kebede-Gym-7x" });
    expect(short.status).toBe(400);
    expect(short.body.message).toContain("at least 16");
    expect((await c.post("/auth/password", { currentPassword: PASSWORD, newPassword: "Longer-Kebede-Gym-7x" })).status).toBe(200);

    for (let i = 0; i < 3; i++) await login("policy-user@example.com", "Wrong-Password-123");
    const locked = await login("policy-user@example.com", "Longer-Kebede-Gym-7x");
    expect(locked.res.status).toBe(423);
  });

  it("can require two-step sign-in for every account", async () => {
    expect((await put("security", { ...DEFAULT_SECURITY_SETTINGS, mfaForAll: true })).status).toBe(200);
    await createUser(prisma, { email: "mfa-all@example.com", password: PASSWORD, roleNames: ["Plain staff"] });
    const { c, res } = await login("mfa-all@example.com");
    expect(res.body.me.restrictions).toContain("mfa_setup");
    expect((await c.get("/analytics/dashboard")).status).toBe(403);
    expect((await c.get("/settings/app")).status).toBe(200);
    expect((await put("security", DEFAULT_SECURITY_SETTINGS)).status).toBe(200);
  });

  it("exports the audit log as Excel and records the export", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/audit/export?action=settings.")
      .set("X-Forwarded-For", admin.ip)
      .set("Cookie", [...admin.cookies].map(([k, v]) => `${k}=${v}`).join("; "))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (x: Buffer) => chunks.push(x));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/audit-log-\d{4}-\d{2}-\d{2}\.xlsx/);
    expect((res.body as Buffer).subarray(0, 2).toString()).toBe("PK");
    const entry = await prisma.auditLog.findFirst({ where: { action: "export.audit" }, orderBy: { id: "desc" } });
    expect(entry?.after).toMatchObject({ action: "settings." });
    const { c } = await login("plain-staff@example.com");
    expect((await c.get("/audit/export")).status).toBe(403);
  });

  it("turns check-in off and on, and the server enforces it", async () => {
    await put("features", { checkIn: false });
    const { c } = await login("door-staff@example.com");
    expect(((await c.get("/settings/app")).body as AppSettings).features.checkIn).toBe(false);
    const off = await c.post("/check-ins", { scan: "M-000001", area: "gym" });
    expect(off.status).toBe(403);
    expect(off.body.code).toBe("check_in_disabled");
    expect((await c.get("/check-ins/stats")).status).toBe(403);
    expect((await c.get("/analytics/check-ins?from=2026-01-01&to=2026-01-31")).status).toBe(403);

    expect((await put("features", { checkIn: true })).status).toBe(200);
    expect((await c.get("/check-ins/stats")).status).toBe(200);
    expect((await c.get("/analytics/check-ins?from=2026-01-01&to=2026-01-31")).status).toBe(200);
    expect((await put("features", { checkIn: "yes" })).status).toBe(400);

    const audit = await prisma.auditLog.findFirst({ where: { action: "settings.features" }, orderBy: { id: "desc" } });
    expect(audit?.after).toEqual({ checkIn: true });
  });
});
