import { existsSync } from "node:fs";
import { defineConfig, env } from "prisma/config";

if (existsSync("../../.env")) process.loadEnvFile("../../.env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.MIGRATION_DATABASE_URL || env("DATABASE_URL"),
  },
});
