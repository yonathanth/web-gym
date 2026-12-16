import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_THEME_COLOR } from "@gym/shared";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { SettingsService } from "../src/settings/settings.service.js";
import { createApp } from "./helpers.js";

describe("platform", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
  });

  afterAll(() => app.close());

  it("reports health", async () => {
    const res = await http().get("/api/health").expect(200);
    expect(res.body).toMatchObject({ status: "ok", database: "up" });
  });

  it("serves public settings and ignores invalid stored values", async () => {
    await prisma.setting.upsert({ where: { key: "theme.color" }, create: { key: "theme.color", value: "javascript:alert(1)" }, update: { value: "javascript:alert(1)" } });
    app.get(SettingsService).invalidate();
    expect((await http().get("/api/settings/public")).body.themeColor).toBe(DEFAULT_THEME_COLOR);
    await prisma.setting.update({ where: { key: "theme.color" }, data: { value: "#1E3A8A" } });
    app.get(SettingsService).invalidate();
    expect((await http().get("/api/settings/public")).body.themeColor).toBe("#1e3a8a");
  });

  it("rate limits browsers per client but not the web server's own page renders", async () => {
    const burst = async (forwarded?: string) => {
      const statuses: number[] = [];
      for (let i = 0; i < 8; i++) {
        const batch = await Promise.all(Array.from({ length: 40 }, () => (forwarded ? http().get("/api/settings/public").set("X-Forwarded-For", forwarded) : http().get("/api/settings/public"))));
        statuses.push(...batch.map((r) => r.status));
      }
      return statuses;
    };
    expect((await burst()).every((s) => s === 200)).toBe(true);
    expect(await burst("10.250.0.9")).toContain(429);
  });

  it("sets security headers", async () => {
    const res = await http().get("/api/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("only allows the web origin", async () => {
    expect((await http().get("/api/health").set("Origin", "http://localhost:3000")).headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect((await http().get("/api/health").set("Origin", "https://evil.example")).headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("requires sign-in for protected routes", async () => {
    const res = await http().get("/api/users").expect(401);
    expect(res.body).toMatchObject({ code: "unauthenticated" });
  });

  it("hides internals on unknown routes", async () => {
    const res = await http().get("/api/nope").expect(404);
    expect(JSON.stringify(res.body)).not.toMatch(/stack|\.ts:/);
  });

  it("rejects oversized bodies", async () => {
    await http().post("/api/auth/login").set("Content-Type", "application/json").send(JSON.stringify({ x: "a".repeat(200_000) })).expect(413);
  });
});
