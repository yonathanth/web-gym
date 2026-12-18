import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { hash } from "@node-rs/argon2";
import { DEFAULT_SECURITY_SETTINGS, type Me } from "@gym/shared";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap.js";
import { parseEnv } from "../src/config/env.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { SETTING_KEYS } from "../src/settings/settings.keys.js";
import { SettingsService } from "../src/settings/settings.service.js";
import { currentStep, hotp } from "../src/security/totp.js";

export async function createApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false });
  configureApp(app, parseEnv(process.env));
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

let ipCounter = 1;

export class Client {
  readonly cookies = new Map<string, string>();
  readonly ip = `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

  constructor(private readonly app: INestApplication) {}

  private store(res: request.Response) {
    const header = res.headers["set-cookie"] as unknown as string[] | undefined;
    for (const line of header ?? []) {
      const [pair, ...attrs] = line.split(";");
      const [name, ...rest] = pair!.split("=");
      const value = rest.join("=");
      const expired = attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a.trim()));
      if (expired || !value) this.cookies.delete(name!.trim());
      else this.cookies.set(name!.trim(), value);
    }
    return res;
  }

  private cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async send(method: "get" | "post" | "put" | "patch" | "delete", path: string, body?: unknown, options: { csrf?: boolean } = {}) {
    if (method !== "get" && options.csrf !== false && !this.cookies.has("gym_csrf")) await this.send("get", "/auth/csrf");
    let req = request(this.app.getHttpServer())[method](`/api${path}`).set("X-Forwarded-For", this.ip).set("Cookie", this.cookieHeader());
    if (method !== "get" && options.csrf !== false) req = req.set("X-CSRF-Token", this.cookies.get("gym_csrf") ?? "");
    if (body !== undefined) req = req.send(body as object);
    return this.store(await req);
  }

  get(path: string) {
    return this.send("get", path);
  }
  post(path: string, body?: unknown) {
    return this.send("post", path, body ?? {});
  }
  put(path: string, body: unknown) {
    return this.send("put", path, body);
  }
  patch(path: string, body: unknown) {
    return this.send("patch", path, body);
  }
  delete(path: string) {
    return this.send("delete", path);
  }
}

export function totpFor(secret: string, offset = 0) {
  return hotp(secret, currentStep() + offset);
}

export async function createUser(
  prisma: PrismaService,
  input: { email: string; fullName?: string; password: string; roleNames: string[]; mustChangePassword?: boolean },
) {
  const roles = await prisma.role.findMany({ where: { name: { in: input.roleNames } } });
  return prisma.user.create({
    data: {
      email: input.email,
      fullName: input.fullName ?? "Test User",
      passwordHash: await hash(input.password),
      mustChangePassword: input.mustChangePassword ?? false,
      roles: { create: roles.map((r) => ({ roleId: r.id })) },
    },
  });
}

export async function setMfaForAdmins(app: INestApplication, mfaForAdmins: boolean) {
  const prisma = app.get(PrismaService);
  const key = SETTING_KEYS.security;
  const value = { ...DEFAULT_SECURITY_SETTINGS, mfaForAdmins };
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  app.get(SettingsService).invalidate();
}

export async function setCheckIn(app: INestApplication, checkIn: boolean) {
  const prisma = app.get(PrismaService);
  const key = SETTING_KEYS.features;
  await prisma.setting.upsert({ where: { key }, create: { key, value: { checkIn } }, update: { value: { checkIn } } });
  app.get(SettingsService).invalidate();
}

export async function ensureRole(prisma: PrismaService, name: string, permissions: string[], isOwner = false) {
  const existing = await prisma.role.findUnique({ where: { name } });
  if (existing) return existing;
  return prisma.role.create({ data: { name, isOwner, isSystem: isOwner, permissions: { create: permissions.map((permission) => ({ permission })) } } });
}

export async function signInWithMfa(app: INestApplication, email: string, password: string): Promise<{ client: Client; secret: string; me: Me }> {
  const client = new Client(app);
  const login = await client.post("/auth/login", { email, password });
  if (login.body.status !== "ok") throw new Error(`Expected direct login, got ${JSON.stringify(login.body)}`);
  const setup = await client.post("/auth/mfa/setup");
  const enabled = await client.post("/auth/mfa/enable", { code: totpFor(setup.body.secret) });
  if (enabled.status !== 200) throw new Error(`MFA enable failed: ${JSON.stringify(enabled.body)}`);
  return { client, secret: setup.body.secret, me: enabled.body.me };
}
