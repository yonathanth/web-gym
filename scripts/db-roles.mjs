import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { fail, loadEnv, sql } from "./db-tools.mjs";

const APPEND_ONLY = [
  "audit_log", "business_days", "cash_movements", "check_ins", "debit_note_lines", "debit_notes", "expenses", "payments",
  "refund_lines", "refunds", "sale_lines", "sales", "sale_receipts", "stock_movements", "stock_receipts", "withholdings",
];
const NO_DELETE = ["cash_sessions", "fiscal_documents"];

function scramVerifier(password) {
  const salt = randomBytes(16);
  const iterations = 4096;
  const salted = pbkdf2Sync(password.normalize("NFKC"), salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

const env = loadEnv();
const appUser = process.env.DB_APP_USER ?? "webgym_app";
const password = process.env.DB_APP_PASSWORD;
if (!/^[a-z][a-z0-9_]{2,62}$/.test(appUser)) fail("DB_APP_USER may only use lowercase letters, digits and _.");
if (appUser === env.user) fail("DB_APP_USER must differ from POSTGRES_USER, which owns the schema and runs migrations.");
if (!password || password.length < 20) fail("Set DB_APP_PASSWORD to a random password of at least 20 characters (openssl rand -base64 24).");

const db = env.db;
const verifier = scramVerifier(password);
const list = (tables) => tables.map((t) => `"${t}"`).join(", ");

const statements = [
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${appUser}') THEN
       CREATE ROLE "${appUser}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${verifier}';
     ELSE
       ALTER ROLE "${appUser}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${verifier}';
     END IF;
   END $$`,
  `REVOKE ALL ON DATABASE "${db}" FROM PUBLIC`,
  `GRANT CONNECT, TEMPORARY ON DATABASE "${db}" TO "${appUser}"`,
  `REVOKE CREATE ON SCHEMA public FROM PUBLIC`,
  `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "${appUser}"`,
  `GRANT USAGE ON SCHEMA public TO "${appUser}"`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${appUser}"`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "${appUser}"`,
  `REVOKE ALL ON "_prisma_migrations" FROM "${appUser}"`,
  `REVOKE UPDATE, DELETE, TRUNCATE ON ${list(APPEND_ONLY)} FROM "${appUser}"`,
  `REVOKE DELETE, TRUNCATE ON ${list(NO_DELETE)} FROM "${appUser}"`,
  `ALTER DEFAULT PRIVILEGES FOR ROLE "${env.user}" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${appUser}"`,
  `ALTER DEFAULT PRIVILEGES FOR ROLE "${env.user}" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO "${appUser}"`,
];

try {
  await sql(env, db, statements.join(";\n"));
} catch (e) {
  fail(e.message.replace(/SCRAM-SHA-256\$[^']+/g, "[verifier]"));
}
console.log(`"${appUser}" can read and write app data in "${db}" but can't change the schema, disable triggers, or update/delete ledger and audit rows.`);
console.log(`Point DATABASE_URL for the API at "${appUser}". Keep "${env.user}" for migrations (pnpm db:deploy) and backups only. Re-run this after every migration.`);
