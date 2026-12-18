import { Controller, Get, type INestApplication, Module } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole, setMfaForAdmins, signInWithMfa } from "./helpers.js";

const PASSWORD = "Strong-Test-Pass-77";

describe("roles and permissions", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: Client;
  let ownerRoleId: string;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await setMfaForAdmins(app, true);
    ownerRoleId = (await ensureRole(prisma, "Owner", [], true)).id;
    await createUser(prisma, { email: "boss@example.com", fullName: "Top Boss", password: PASSWORD, roleNames: ["Owner"] });
    ({ client: owner } = await signInWithMfa(app, "boss@example.com", PASSWORD));
  });

  afterAll(async () => {
    await setMfaForAdmins(app, false);
    await app.close();
  });

  it("applies role changes on the very next request", async () => {
    const role = await owner.post("/roles", { name: "Cashier", description: "Counter", permissions: ["sales.create", "sales.view"] });
    expect(role.status).toBe(201);

    const created = await owner.post("/users", { email: "cashier@example.com", fullName: "Kebede Alemu", roleIds: [role.body.id] });
    expect(created.status).toBe(201);
    expect(created.body.user.mustChangePassword).toBe(true);
    const temporary: string = created.body.temporaryPassword;

    const cashier = new Client(app);
    const login = await cashier.post("/auth/login", { email: "cashier@example.com", password: temporary });
    expect(login.body.me.restrictions).toEqual(["password_change"]);
    await cashier.post("/auth/password", { currentPassword: temporary, newPassword: PASSWORD });

    expect((await cashier.get("/users")).status).toBe(403);
    expect((await cashier.get("/audit")).status).toBe(403);

    await owner.patch(`/roles/${role.body.id}`, { name: "Cashier", permissions: ["sales.create", "sales.view", "users.view"] });
    expect((await cashier.get("/users")).status).toBe(200);
    expect((await cashier.get("/auth/me")).body.permissions).toContain("users.view");

    await owner.patch(`/roles/${role.body.id}`, { name: "Cashier", permissions: ["sales.create", "sales.view", "users.view", "audit.view"] });
    const restricted = await cashier.get("/users");
    expect(restricted.status).toBe(403);
    expect(restricted.body.code).toBe("mfa_setup");
  });

  it("disabling a user ends their sessions immediately", async () => {
    const frontDesk = await owner.post("/roles", { name: "Door", permissions: ["checkin.operate"] });
    await createUser(prisma, { email: "door@example.com", password: PASSWORD, roleNames: ["Door"] });
    const door = new Client(app);
    await door.post("/auth/login", { email: "door@example.com", password: PASSWORD });
    expect((await door.get("/auth/me")).status).toBe(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: "door@example.com" } });
    expect((await owner.patch(`/users/${user.id}`, { status: "disabled" })).status).toBe(200);
    expect((await door.get("/auth/me")).status).toBe(401);
    expect((await door.post("/auth/login", { email: "door@example.com", password: PASSWORD })).status).toBe(401);
    expect(frontDesk.status).toBe(201);
  });

  it("protects the Owner role and the last owner", async () => {
    expect((await owner.patch(`/roles/${ownerRoleId}`, { name: "Owner", permissions: [] })).status).toBe(403);
    expect((await owner.delete(`/roles/${ownerRoleId}`)).status).toBe(403);

    const me = (await owner.get("/auth/me")).body;
    expect((await owner.patch(`/users/${me.id}`, { status: "disabled" })).body.code).toBe("self");

    await prisma.user.updateMany({ where: { id: { not: me.id }, roles: { some: { roleId: ownerRoleId } } }, data: { status: "disabled" } });
    const manager = await owner.post("/roles", { name: "Ops", permissions: ["sales.view"] });
    const demote = await owner.patch(`/users/${me.id}`, { roleIds: [manager.body.id] });
    expect(demote.status).toBe(400);
    expect(demote.body.code).toBe("last_owner");
  });

  it("blocks privilege escalation by non-owners", async () => {
    const admin = await owner.post("/roles", {
      name: "User admin",
      permissions: ["users.view", "users.manage", "roles.view", "roles.manage", "sales.view"],
    });
    await createUser(prisma, { email: "admin@example.com", fullName: "Selam Tadesse", password: PASSWORD, roleNames: ["User admin"] });
    const { client: userAdmin } = await signInWithMfa(app, "admin@example.com", PASSWORD);

    const grab = await userAdmin.post("/roles", { name: "Sneaky", permissions: ["finance.close"] });
    expect(grab.status).toBe(403);
    expect(grab.body.code).toBe("privilege_escalation");

    const widen = await userAdmin.patch(`/roles/${admin.body.id}`, { name: "User admin", permissions: ["users.view", "users.manage", "roles.view", "roles.manage", "sales.view", "settings.manage"] });
    expect(widen.status).toBe(403);

    const asOwner = await userAdmin.post("/users", { email: "new-owner@example.com", fullName: "New Owner", roleIds: [ownerRoleId] });
    expect(asOwner.status).toBe(403);

    const boss = await prisma.user.findUniqueOrThrow({ where: { email: "boss@example.com" } });
    expect((await userAdmin.post(`/users/${boss.id}/reset-password`)).status).toBe(403);

    const allowed = await userAdmin.post("/roles", { name: "Viewer", permissions: ["sales.view"] });
    expect(allowed.status).toBe(201);
  });

  it("rejects unknown permissions and duplicate names", async () => {
    expect((await owner.post("/roles", { name: "Bad", permissions: ["root.all"] })).status).toBe(400);
    await owner.post("/roles", { name: "Twin", permissions: [] });
    expect((await owner.post("/roles", { name: "Twin", permissions: [] })).status).toBe(409);
  });

  it("records every change in a tamper-evident audit log", async () => {
    const log = await owner.get("/audit?limit=100");
    const actions = log.body.entries.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["auth.login", "auth.mfa_enabled", "role.create", "role.update", "user.create", "user.update"]));
    expect(JSON.stringify(log.body)).not.toMatch(/passwordHash|argon2/);

    expect((await owner.get("/audit/verify")).body.ok).toBe(true);
    await expect(prisma.$executeRawUnsafe(`UPDATE audit_log SET action = 'tampered' WHERE id = 1`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM audit_log`)).rejects.toThrow(/append-only/);
  });
});

describe("route access audit", () => {
  it("refuses to start when a route has no access rule", async () => {
    @Controller("forgotten")
    class ForgottenController {
      @Get()
      open() {
        return "oops";
      }
    }
    @Module({ imports: [AppModule], controllers: [ForgottenController] })
    class BrokenModule {}

    const moduleRef = await Test.createTestingModule({ imports: [BrokenModule] }).compile();
    const app = moduleRef.createNestApplication();
    await expect(app.init()).rejects.toThrow(/ForgottenController\.open/);
    await app.close().catch(() => undefined);
  });
});
