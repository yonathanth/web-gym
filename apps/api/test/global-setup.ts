import { execSync } from "node:child_process";
import { adminQuery, templateFor } from "./test-database.js";

export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const template = templateFor(url);
  await adminQuery(url, `DROP DATABASE IF EXISTS "${template}" WITH (FORCE)`, `CREATE DATABASE "${template}"`);

  const target = new URL(url);
  target.pathname = `/${template}`;
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: { ...process.env, DATABASE_URL: target.toString() } });

  return () => adminQuery(url, `DROP DATABASE IF EXISTS "${template}" WITH (FORCE)`);
}
