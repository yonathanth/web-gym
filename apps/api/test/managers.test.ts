import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole, setMfaForAdmins } from "./helpers.js";

const PASSWORD = "Strong-Manager-Pass-52";

describe("managers looking after staff accounts", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let manager: Client;
  let deskRoleId: string;
  let managerRoleId: string;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await setMfaForAdmins(app, false);
    managerRoleId = (await ensureRole(prisma, "Floor manager", ["users.view", "users.manage", "sales.view", "sales.create", "members.view"])).id;
    deskRoleId = (await ensureRole(prisma, "Floor desk", ["sales.view", "sales.create"])).id;
    await createUser(prisma, { email: "floor-manager@example.com", fullName: "Tsion Alemayehu", password: PASSWORD, roleNames: ["Floor manager"] });
    await createUser(prisma, { email: "floor-peer@example.com", fullName: "Yared Getachew", password: PASSWORD, roleNames: ["Floor manager"] });
    manager = new Client(app);
    const login = await manager.post("/auth/login", { email: "floor-manager@example.com", password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.me.restrictions).toEqual([]);
  });

  afterAll(() => app.close());

  it("creates and edits staff below them, but can't disable them", async () => {
    const created = await manager.post("/users", { email: "floor-desk@example.com", fullName: "Rahel Mulugeta", roleIds: [deskRoleId] });
    expect(created.status).toBe(201);
    const id: string = created.body.user.id;
    expect((await manager.patch(`/users/${id}`, { fullName: "Rahel M. Mulugeta", phone: "0911000000" })).status).toBe(200);
    expect((await manager.post(`/users/${id}/reset-password`)).status).toBe(200);
    const disable = await manager.patch(`/users/${id}`, { status: "disabled" });
    expect(disable.status).toBe(403);
    expect(disable.body.code).toBe("owner_only");
  });

  it("can't create managers or touch other managers", async () => {
    expect((await manager.post("/users", { email: "floor-new-mgr@example.com", fullName: "Bereket Tadesse", roleIds: [managerRoleId] })).status).toBe(403);
    const peer = await prisma.user.findUniqueOrThrow({ where: { email: "floor-peer@example.com" } });
    expect((await manager.patch(`/users/${peer.id}`, { fullName: "Changed" })).status).toBe(403);
    expect((await manager.post(`/users/${peer.id}/reset-password`)).status).toBe(403);
  });

  it("asks admins for two-step sign-in only when the policy is on", async () => {
    await setMfaForAdmins(app, true);
    const c = new Client(app);
    const login = await c.post("/auth/login", { email: "floor-peer@example.com", password: PASSWORD });
    expect(login.body.me.restrictions).toEqual(["mfa_setup"]);
    await setMfaForAdmins(app, false);
    expect((await c.get("/users")).status).toBe(200);
  });
});
