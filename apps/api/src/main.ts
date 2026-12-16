import "reflect-metadata";
import { existsSync } from "node:fs";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module.js";
import { configureApp } from "./bootstrap.js";
import { ENV } from "./config/config.module.js";
import type { Env } from "./config/env.js";

if (process.env.ENV_FILE) process.loadEnvFile(process.env.ENV_FILE);
else if (process.env.NODE_ENV !== "production" && existsSync("../../.env")) process.loadEnvFile("../../.env");

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, bodyParser: false });
  app.useLogger(app.get(Logger));
  const env = app.get<Env>(ENV);
  configureApp(app, env);
  await app.listen(env.API_PORT, env.API_HOST);
}

void main();
