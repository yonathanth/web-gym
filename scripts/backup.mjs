import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { finished } from "node:stream/promises";
import { fail, loadEnv, MAGIC, pgCommand, requireKey, run } from "./db-tools.mjs";

const args = process.argv.slice(2);
const env = loadEnv();
const key = requireKey(env, args.includes("--plain"));

mkdirSync(env.dir, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const name = `${env.db}-${stamp}.dump${key ? ".enc" : ""}`;
const path = join(env.dir, name);

const file = createWriteStream(path, { mode: 0o600 });
const dump = new PassThrough();
let cipher = null;
if (key) {
  const iv = randomBytes(12);
  cipher = createCipheriv("aes-256-gcm", key, iv);
  file.write(MAGIC);
  file.write(iv);
  dump.pipe(cipher).pipe(file, { end: false });
} else {
  dump.pipe(file);
}

const [cmd, cmdArgs] = pgCommand(env, "pg_dump", env.db, ["--format=custom", "--no-owner", "--no-privileges"]);
try {
  await run(cmd, cmdArgs, { output: dump });
  if (cipher) {
    await finished(cipher);
    file.end(cipher.getAuthTag());
  }
  await finished(file);
} catch (e) {
  rmSync(path, { force: true });
  fail(e.message);
}

const hash = createHash("sha256");
await finished(createReadStream(path).on("data", (c) => hash.update(c)));
const digest = hash.digest("hex");
writeFileSync(`${path}.sha256`, `${digest}  ${name}\n`, { mode: 0o600 });

let removed = 0;
if (env.keepDays > 0) {
  const cutoff = Date.now() - env.keepDays * 86_400_000;
  for (const f of readdirSync(env.dir)) {
    if (!f.startsWith(`${env.db}-`) || !/\.dump(\.enc)?(\.sha256)?$/.test(f)) continue;
    const full = join(env.dir, f);
    if (statSync(full).mtimeMs < cutoff) {
      rmSync(full);
      removed++;
    }
  }
}

const size = statSync(path).size;
console.log(`backup written: ${path} (${(size / 1024).toFixed(1)} KiB, ${key ? "encrypted" : "NOT encrypted"})`);
console.log(`sha256: ${digest}`);
if (removed) console.log(`removed ${removed} file(s) older than ${env.keepDays} days`);
