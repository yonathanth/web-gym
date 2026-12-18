import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { hotp } from "../src/security/totp.js";
import { Client, createApp, createUser, ensureRole, setMfaForAdmins, totpFor } from "./helpers.js";

const OWNER_PASSWORD = "Initial-Owner-Pass-1";
const NEW_PASSWORD = "Brand-New-Secret-42";

describe("authentication", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await setMfaForAdmins(app, true);
    await ensureRole(prisma, "Owner", [], true);
    await ensureRole(prisma, "Front desk", ["sales.create", "sales.view"]);
  });

  afterAll(async () => {
    await setMfaForAdmins(app, false);
    await app.close();
  });

  it("rejects state-changing requests without a CSRF token", async () => {
    const client = new Client(app);
    const res = await client.send("post", "/auth/login", { email: "x@example.com", password: "whatever" }, { csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("csrf");
  });

  it("rejects requests from another origin", async () => {
    const client = new Client(app);
    await client.get("/auth/csrf");
    const res = await (await import("supertest"))
      .default(app.getHttpServer())
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .set("Cookie", `gym_csrf=${client.cookies.get("gym_csrf")}`)
      .set("X-CSRF-Token", client.cookies.get("gym_csrf")!)
      .send({ email: "x@example.com", password: "whatever" });
    expect(res.status).toBe(403);
  });

  it("gives the same answer for unknown emails and wrong passwords", async () => {
    await createUser(prisma, { email: "same@example.com", password: OWNER_PASSWORD, roleNames: ["Front desk"] });
    const client = new Client(app);
    const unknown = await client.post("/auth/login", { email: "nobody@example.com", password: OWNER_PASSWORD });
    const wrong = await client.post("/auth/login", { email: "same@example.com", password: "Wrong-Password-99" });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it("walks a new owner through password change and MFA setup before anything else", async () => {
    await createUser(prisma, { email: "abeba@example.com", fullName: "Abeba Bekele", password: OWNER_PASSWORD, roleNames: ["Owner"], mustChangePassword: true });
    const client = new Client(app);

    const login = await client.post("/auth/login", { email: "abeba@example.com", password: OWNER_PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.me.restrictions).toEqual(["password_change", "mfa_setup"]);
    expect(client.cookies.get("gym_at")).toBeTruthy();

    const blocked = await client.get("/users");
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe("password_change");

    const weak = await client.post("/auth/password", { currentPassword: OWNER_PASSWORD, newPassword: "short" });
    expect(weak.status).toBe(400);
    expect(weak.body.code).toBe("password_policy");

    const reused = await client.post("/auth/password", { currentPassword: OWNER_PASSWORD, newPassword: OWNER_PASSWORD });
    expect(reused.body.code).toBe("password_reused");

    const changed = await client.post("/auth/password", { currentPassword: OWNER_PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.status).toBe(200);
    expect(changed.body.restrictions).toEqual(["mfa_setup"]);

    expect((await client.get("/users")).body.code).toBe("mfa_setup");

    const setup = await client.post("/auth/mfa/setup");
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect((await client.post("/auth/mfa/enable", { code: "000000" })).status).toBe(400);

    const enabled = await client.post("/auth/mfa/enable", { code: totpFor(setup.body.secret) });
    expect(enabled.status).toBe(200);
    expect(enabled.body.recoveryCodes).toHaveLength(10);
    expect(enabled.body.me.restrictions).toEqual([]);

    expect((await client.get("/users")).status).toBe(200);

    await client.post("/auth/logout");
    expect((await client.get("/auth/me")).status).toBe(401);

    const second = new Client(app);
    const again = await second.post("/auth/login", { email: "abeba@example.com", password: NEW_PASSWORD });
    expect(again.body).toEqual({ status: "mfa_required" });
    expect(second.cookies.get("gym_at")).toBeUndefined();
    const lastStep = Number((await prisma.user.findUniqueOrThrow({ where: { email: "abeba@example.com" } })).mfaLastStep);
    expect((await second.post("/auth/mfa/verify", { code: hotp(setup.body.secret, lastStep) })).status).toBe(401);

    const verified = await second.post("/auth/mfa/verify", { code: hotp(setup.body.secret, lastStep + 1) });
    expect(verified.status).toBe(200);
    expect(verified.body.me.email).toBe("abeba@example.com");

    const replay = new Client(app);
    await replay.post("/auth/login", { email: "abeba@example.com", password: NEW_PASSWORD });
    expect((await replay.post("/auth/mfa/verify", { code: hotp(setup.body.secret, lastStep + 1) })).status).toBe(401);
    const recovery = await replay.post("/auth/mfa/verify", { recoveryCode: enabled.body.recoveryCodes[0] });
    expect(recovery.status).toBe(200);

    const reuse = new Client(app);
    await reuse.post("/auth/login", { email: "abeba@example.com", password: NEW_PASSWORD });
    expect((await reuse.post("/auth/mfa/verify", { recoveryCode: enabled.body.recoveryCodes[0] })).status).toBe(401);
  });

  it("locks an account after repeated failures", async () => {
    await createUser(prisma, { email: "lock@example.com", password: OWNER_PASSWORD, roleNames: ["Front desk"] });
    for (let i = 0; i < 5; i++) {
      const client = new Client(app);
      expect((await client.post("/auth/login", { email: "lock@example.com", password: `Wrong-Password-${i}x` })).status).toBe(401);
    }
    const client = new Client(app);
    const locked = await client.post("/auth/login", { email: "lock@example.com", password: OWNER_PASSWORD });
    expect(locked.status).toBe(423);
    expect(locked.body.code).toBe("locked");
  });

  it("rotates refresh tokens and revokes the session when an old one is reused", async () => {
    await createUser(prisma, { email: "rotate@example.com", password: OWNER_PASSWORD, roleNames: ["Front desk"] });
    const client = new Client(app);
    await client.post("/auth/login", { email: "rotate@example.com", password: OWNER_PASSWORD });
    const oldRefresh = client.cookies.get("gym_rt")!;
    const oldAccess = client.cookies.get("gym_at")!;

    expect((await client.post("/auth/refresh")).status).toBe(204);
    expect(client.cookies.get("gym_rt")).not.toBe(oldRefresh);
    expect(client.cookies.get("gym_at")).not.toBe(oldAccess);
    expect((await client.get("/auth/me")).status).toBe(200);

    const racer = new Client(app);
    racer.cookies.set("gym_rt", oldRefresh);
    expect((await racer.post("/auth/refresh")).status).toBe(409);

    await prisma.session.updateMany({ where: { user: { email: "rotate@example.com" } }, data: { rotatedAt: new Date(Date.now() - 120_000) } });
    const thief = new Client(app);
    thief.cookies.set("gym_rt", oldRefresh);
    expect((await thief.post("/auth/refresh")).status).toBe(401);
    expect((await client.get("/auth/me")).status).toBe(401);
  });

  it("expires idle sessions", async () => {
    await createUser(prisma, { email: "idle@example.com", password: OWNER_PASSWORD, roleNames: ["Front desk"] });
    const client = new Client(app);
    await client.post("/auth/login", { email: "idle@example.com", password: OWNER_PASSWORD });
    await prisma.session.updateMany({ where: { user: { email: "idle@example.com" } }, data: { lastSeenAt: new Date(Date.now() - 31 * 60_000) } });
    expect((await client.get("/auth/me")).status).toBe(401);
    expect((await client.post("/auth/refresh")).status).toBe(401);
  });

  it("lists and revokes own sessions", async () => {
    await createUser(prisma, { email: "multi@example.com", password: OWNER_PASSWORD, roleNames: ["Front desk"] });
    const laptop = new Client(app);
    const phone = new Client(app);
    await laptop.post("/auth/login", { email: "multi@example.com", password: OWNER_PASSWORD });
    await phone.post("/auth/login", { email: "multi@example.com", password: OWNER_PASSWORD });

    const sessions = await laptop.get("/auth/sessions");
    expect(sessions.body).toHaveLength(2);
    expect(sessions.body.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    expect((await laptop.post("/auth/sessions/revoke-others")).body.revoked).toBe(1);
    expect((await phone.get("/auth/me")).status).toBe(401);
    expect((await laptop.get("/auth/me")).status).toBe(200);
  });

  it("rate limits sign-in attempts per address", async () => {
    const client = new Client(app);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await client.post("/auth/login", { email: "flood@example.com", password: "Whatever-123-x" })).status);
    expect(statuses).toContain(429);
  });
});
