import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "..");
export const MAGIC = Buffer.from("WGBK1\n");

export function loadEnv() {
  const file = resolve(ROOT, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
  const mode = process.env.BACKUP_MODE ?? "docker";
  if (mode !== "docker" && mode !== "direct") fail(`BACKUP_MODE must be "docker" or "direct", not "${mode}".`);
  const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  const parsed = url ? new URL(url) : null;
  return {
    mode,
    user: process.env.POSTGRES_USER ?? (parsed ? decodeURIComponent(parsed.username) : "webgym"),
    db: process.env.POSTGRES_DB ?? (parsed ? parsed.pathname.slice(1) : "webgym"),
    url,
    dir: resolve(ROOT, process.env.BACKUP_DIR ?? "backups"),
    keepDays: Number(process.env.BACKUP_KEEP_DAYS ?? 30),
    key: process.env.BACKUP_ENCRYPTION_KEY ? Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, "base64") : null,
    production: process.env.NODE_ENV === "production",
  };
}

export function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

export function requireKey(env, allowPlain) {
  if (env.key && env.key.length !== 32) fail("BACKUP_ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32).");
  if (!env.key && (env.production || !allowPlain)) fail("Set BACKUP_ENCRYPTION_KEY. Backups hold personal and financial data and must be encrypted.");
  return env.key;
}

function databaseUrl(env, db) {
  if (!env.url) fail("Set MIGRATION_DATABASE_URL (the database owner) or DATABASE_URL.");
  const u = new URL(env.url);
  u.pathname = `/${db}`;
  u.search = "";
  return u.toString();
}

export function pgCommand(env, tool, db, args) {
  if (env.mode === "docker") return ["docker", ["compose", "exec", "-T", "db", tool, "-U", env.user, `--dbname=${db}`, ...args]];
  return [tool, [`--dbname=${databaseUrl(env, db)}`, ...args]];
}

export function run(command, args, { input, output, capture = false } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: [input ? "pipe" : "ignore", output || capture ? "pipe" : "inherit", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    if (capture) child.stdout.on("data", (d) => (stdout += d));
    if (output) child.stdout.pipe(output);
    if (input) input.pipe(child.stdin);
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise(stdout) : reject(new Error(`${command} ${args.slice(0, 6).join(" ")} exited with ${code}: ${stderr.trim()}`))));
  });
}

export async function sql(env, db, query) {
  const [cmd, args] = pgCommand(env, "psql", db, ["-At", "-v", "ON_ERROR_STOP=1", "-c", query]);
  return (await run(cmd, args, { capture: true })).trim();
}
