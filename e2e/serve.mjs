import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const WORK = join(ROOT, "e2e", ".work");
const PORTS = { proxy: 3100, web: 3101, api: 4100 };
const DB = "webgym_e2e";
const APP_USER = "webgym_e2e_app";

process.loadEnvFile(join(ROOT, ".env"));
const ownerUrl = new URL(process.env.DATABASE_URL);
const dbUrl = (user, password, db) => {
  const u = new URL(ownerUrl);
  if (user) u.username = user;
  if (password) u.password = password;
  u.pathname = `/${db}`;
  return u.toString();
};

const pg = createRequire(join(ROOT, "apps", "api", "package.json"))("pg");
const admin = new pg.Client({ connectionString: dbUrl(null, null, "postgres") });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS "${DB}" WITH (FORCE)`);
await admin.query(`CREATE DATABASE "${DB}"`);
await admin.end();

const owner = dbUrl(null, null, DB);
const appPassword = randomBytes(24).toString("base64url");
const sh = (cmd, args, env, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, ...env } });
sh("npx", ["prisma", "migrate", "deploy"], { DATABASE_URL: owner }, join(ROOT, "apps", "api"));
sh("node", ["scripts/db-roles.mjs"], { POSTGRES_DB: DB, DB_APP_USER: APP_USER, DB_APP_PASSWORD: appPassword });
sh("npx", ["tsx", "prisma/seed.ts"], { DATABASE_URL: owner, SEED_OWNER_EMAIL: "owner@e2e.test", SEED_OWNER_NAME: "Eden Tesfaye", SEED_OWNER_PASSWORD: "Kettle-Bell-Strong-91" }, join(ROOT, "apps", "api"));

mkdirSync(WORK, { recursive: true });
const key = join(WORK, "key.pem");
const cert = join(WORK, "cert.pem");
if (!existsSync(cert)) {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "30", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
}

const origin = `https://localhost:${PORTS.proxy}`;
const common = { ...process.env, NODE_ENV: "production" };
const children = [
  spawn("node", ["dist/main.js"], {
    cwd: join(ROOT, "apps", "api"),
    stdio: "inherit",
    env: {
      ...common,
      API_PORT: String(PORTS.api),
      API_HOST: "127.0.0.1",
      DATABASE_URL: dbUrl(APP_USER, appPassword, DB),
      WEB_ORIGIN: origin,
      DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      FISCAL_PROVIDER: "manual",
      LOG_LEVEL: "warn",
    },
  }),
  spawn("npx", ["next", "start", "-p", String(PORTS.web), "-H", "127.0.0.1"], {
    cwd: join(ROOT, "apps", "web"),
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...common, API_INTERNAL_URL: `http://127.0.0.1:${PORTS.api}` },
  }),
];

const proxy = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const port = req.url.startsWith("/api/") || req.url === "/api" ? PORTS.api : PORTS.web;
  const headers = { ...req.headers, "x-forwarded-for": req.socket.remoteAddress, "x-forwarded-proto": "https", "x-forwarded-host": req.headers.host };
  const upstream = http.request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers);
    up.pipe(res);
  });
  upstream.on("error", () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502);
    res.end("upstream unavailable");
  });
  req.pipe(upstream);
});
proxy.listen(PORTS.proxy, "127.0.0.1");

const stop = () => {
  for (const c of children) c.kill();
  proxy.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
