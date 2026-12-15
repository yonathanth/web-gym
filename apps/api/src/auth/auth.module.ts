import { Global, Module } from "@nestjs/common";
import { DiscoveryModule } from "@nestjs/core";
import { ENV } from "../config/config.module.js";
import type { Env } from "../config/env.js";
import { AUTH_COOKIES } from "./auth.constants.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { AuthCookies } from "./cookies.js";
import { RouteAccessAudit } from "./route-audit.js";
import { SessionService } from "./session.service.js";

@Global()
@Module({
  imports: [DiscoveryModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    RouteAccessAudit,
    { provide: AUTH_COOKIES, inject: [ENV], useFactory: (env: Env) => new AuthCookies(env.NODE_ENV === "production") },
  ],
  exports: [AuthService, SessionService, AUTH_COOKIES],
})
export class AuthModule {}
