import { createDecipheriv, createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { PassThrough } from "node:stream";
import { finished } from "node:stream/promises";
import { fail, loadEnv, MAGIC, pgCommand, requireKey, run, sql } from "./db-tools.mjs";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!file) fail("usage: node scripts/restore.mjs <backup file> [--target <new database name>] [--verify]");
if (!existsSync(file)) fail(`${file} not found.`);

const env = loadEnv();
const target = flag("--target") ?? `${env.db}_restore_${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
if (!/^[a-z][a-z0-9_]{0,62}$/.test(target)) fail("The target database name may only use lowercase letters, digits and _.");
if (target === env.db) fail(`Refusing to restore over the live database "${env.db}". Restore into a new database, check it, then point DATABASE_URL at it.`);

const sumFile = `${file}.sha256`;
if (existsSync(sumFile)) {
  const expected = readFileSync(sumFile, "utf8").split(/\s+/)[0];
  const hash = createHash("sha256");
  await finished(createReadStream(file).on("data", (c) => hash.update(c)));
  if (hash.digest("hex") !== expected) fail("Checksum mismatch: the backup file is damaged or was changed.");
  console.log("checksum ok");
} else {
  console.warn(`warning: no ${basename(sumFile)} next to the backup, skipping the checksum check`);
}

const raw = readFileSync(file);
let dump = raw;
if (raw.subarray(0, MAGIC.length).equals(MAGIC)) {
  const key = requireKey(env, false);
  const iv = raw.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = raw.subarray(raw.length - 16);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    dump = Buffer.concat([decipher.update(raw.subarray(MAGIC.length + 12, raw.length - 16)), decipher.final()]);
  } catch {
    fail("Could not decrypt the backup: wrong BACKUP_ENCRYPTION_KEY or a damaged file.");
  }
  console.log("decrypted and authenticated");
}

const exists = await sql(env, "postgres", `SELECT 1 FROM pg_database WHERE datname = '${target}'`);
if (exists) fail(`Database "${target}" already exists. Pick a new name with --target.`);
await sql(env, "postgres", `CREATE DATABASE "${target}"`);
console.log(`created database ${target}`);

const input = new PassThrough();
input.end(dump);
const [cmd, cmdArgs] = pgCommand(env, "pg_restore", target, ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction"]);
try {
  await run(cmd, cmdArgs, { input });
} catch (e) {
  await sql(env, "postgres", `DROP DATABASE IF EXISTS "${target}"`).catch(() => {});
  fail(`restore failed, ${target} was dropped: ${e.message}`);
}
console.log(`restored ${basename(file)} into ${target}`);

if (args.includes("--verify")) {
  const tables = (await sql(env, target, "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).split("\n").filter(Boolean);
  const count = (db, t) => sql(env, db, `SELECT count(*) FROM "${t}"`);
  let mismatches = 0;
  for (const t of tables) {
    const [a, b] = [await count(target, t), await count(env.db, t).catch(() => "missing")];
    const same = a === b;
    if (!same) mismatches++;
    console.log(`${same ? "ok  " : "DIFF"} ${t.padEnd(28)} restored ${a.padStart(8)}  live ${String(b).padStart(8)}`);
  }
  const lastHash = (db) => sql(env, db, "SELECT coalesce(max(id)::text, '') || ':' || coalesce((SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1), '') FROM audit_log");
  const [ra, la] = [await lastHash(target), await lastHash(env.db)];
  console.log(`${ra === la ? "ok  " : "DIFF"} audit chain head          ${ra.slice(0, 24)}…`);
  console.log(mismatches || ra !== la ? "differences found (expected if the live database changed since the backup)" : "restored copy matches the live database");
}
