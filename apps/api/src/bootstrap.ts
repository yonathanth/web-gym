import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { requestContextMiddleware } from "./common/request-context.js";
import type { Env } from "./config/env.js";

export function configureApp(app: INestApplication, env: Env) {
  const express = app as NestExpressApplication;
  express.disable("x-powered-by");
  express.set("trust proxy", env.TRUST_PROXY);
  express.useBodyParser("json", { limit: "900kb", type: (req: { url?: string }) => !!req.url?.startsWith("/api/imports/") });
  express.useBodyParser("json", { limit: "100kb" });
  express.useBodyParser("urlencoded", { limit: "100kb", extended: false });

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: "same-site" },
      hsts: env.NODE_ENV === "production" ? { maxAge: 31_536_000, includeSubDomains: false, preload: false } : false,
      referrerPolicy: { policy: "no-referrer" },
      frameguard: { action: "deny" },
    }),
  );

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) =>
      callback(null, origin === env.WEB_ORIGIN),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Request-Id"],
    exposedHeaders: ["X-Request-Id"],
    maxAge: 600,
  });

  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(cookieParser());
  app.use(requestContextMiddleware);
  app.setGlobalPrefix("api");
  app.enableShutdownHooks();
}
