import { existsSync } from "node:fs";
import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

if (!process.env.DATABASE_URL && existsSync("../../.env")) process.loadEnvFile("../../.env");

const testDatabaseUrl = (() => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgresql://webgym@127.0.0.1:5435/webgym");
  if (!process.env.TEST_DATABASE_URL) url.pathname = "/webgym_test";
  return url.toString();
})();

process.env.TEST_DATABASE_URL = testDatabaseUrl;

export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    globalSetup: ["test/global-setup.ts"],
    setupFiles: ["test/fresh-database.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      DATABASE_URL: testDatabaseUrl,
      WEB_ORIGIN: "http://localhost:3000",
      DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    },
  },
});
