import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { ENV } from "../config/config.module.js";
import type { Env } from "../config/env.js";
import { safeEqual } from "../security/crypto.service.js";
import { AUTH_COOKIES } from "./auth.constants.js";
import type { AuthCookies } from "./cookies.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(AUTH_COOKIES) private readonly cookies: AuthCookies,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;

    const origin = req.headers.origin;
    if (origin && origin !== this.env.WEB_ORIGIN) throw new ForbiddenException({ message: "Cross-site request blocked.", code: "csrf" });

    const header = req.headers["x-csrf-token"];
    const cookie = this.cookies.read(req, "csrf");
    if (typeof header !== "string" || !cookie || !safeEqual(header, cookie)) {
      throw new ForbiddenException({ message: "Your session needs a refresh. Reload the page and try again.", code: "csrf" });
    }
    return true;
  }
}
