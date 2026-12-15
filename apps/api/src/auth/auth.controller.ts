import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  changePasswordSchema,
  loginSchema,
  mfaDisableSchema,
  mfaEnableSchema,
  mfaVerifySchema,
  passwordConfirmSchema,
  type LoginResponse,
  type Me,
  type MfaSetupResponse,
  type RecoveryCodesResponse,
  type SessionInfo,
} from "@gym/shared";
import type { Request, Response } from "express";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { randomToken } from "../security/crypto.service.js";
import { AUTH_COOKIES } from "./auth.constants.js";
import { AuthService } from "./auth.service.js";
import type { AuthContext } from "./auth.types.js";
import type { AuthCookies } from "./cookies.js";
import { AllowRestricted, Authenticated, CurrentAuth, Public } from "./decorators.js";
import { SessionService } from "./session.service.js";

const STRICT = { default: { limit: 10, ttl: 60_000 } };

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    @Inject(AUTH_COOKIES) private readonly cookies: AuthCookies,
  ) {}

  @Public()
  @Get("csrf")
  @HttpCode(HttpStatus.NO_CONTENT)
  csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!this.cookies.read(req, "csrf")) this.cookies.setCsrf(res, randomToken());
  }

  @Public()
  @Throttle(STRICT)
  @Post("login")
  @HttpCode(HttpStatus.OK)
  async login(@Body(new ZodPipe(loginSchema)) body: z.output<typeof loginSchema>, @Res({ passthrough: true }) res: Response): Promise<LoginResponse> {
    const outcome = await this.auth.login(body.email, body.password);
    this.cookies.setCsrf(res, randomToken());
    if (outcome.kind === "mfa") {
      this.cookies.setMfa(res, outcome.challenge, outcome.expiresAt);
      return { status: "mfa_required" };
    }
    this.cookies.setSession(res, outcome.tokens);
    return { status: "ok", me: outcome.me };
  }

  @Public()
  @Throttle(STRICT)
  @Post("mfa/verify")
  @HttpCode(HttpStatus.OK)
  async verifyMfa(
    @Body(new ZodPipe(mfaVerifySchema)) body: z.output<typeof mfaVerifySchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const { tokens, me } = await this.auth.verifyMfa(this.cookies.read(req, "mfa"), body);
    this.cookies.clearMfa(res);
    this.cookies.setSession(res, tokens);
    this.cookies.setCsrf(res, randomToken());
    return { status: "ok", me };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("refresh")
  async refresh(@Req() req: Request, @Res() res: Response) {
    const token = this.cookies.read(req, "refresh");
    const result = token ? await this.sessions.refresh(token) : ({ kind: "invalid" } as const);
    if (result.kind === "rotated") {
      this.cookies.setSession(res, result.tokens);
      res.status(HttpStatus.NO_CONTENT).end();
    } else if (result.kind === "grace") {
      res.status(HttpStatus.CONFLICT).json({ statusCode: 409, error: "conflict", message: "Session was just refreshed.", code: "refresh_in_progress" });
    } else {
      this.cookies.clearSession(res);
      res.status(HttpStatus.UNAUTHORIZED).json({ statusCode: 401, error: "unauthorized", message: "Please sign in.", code: "unauthenticated" });
    }
  }

  @Public()
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const userId = await this.sessions.revokeByToken({ access: this.cookies.read(req, "access"), refresh: this.cookies.read(req, "refresh") }, "logout");
    if (userId) await this.audit.record({ action: "auth.logout", entityType: "user", entityId: userId, actorId: userId });
    this.cookies.clearSession(res);
  }

  @Authenticated()
  @AllowRestricted("password_change", "mfa_setup")
  @Get("me")
  me(@CurrentAuth() auth: AuthContext): Promise<Me> {
    return this.auth.me(auth);
  }

  @Authenticated()
  @AllowRestricted("password_change", "mfa_setup")
  @Throttle(STRICT)
  @Post("password")
  @HttpCode(HttpStatus.OK)
  changePassword(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(changePasswordSchema)) body: z.output<typeof changePasswordSchema>): Promise<Me> {
    return this.auth.changePassword(auth, body.currentPassword, body.newPassword);
  }

  @Authenticated()
  @AllowRestricted("mfa_setup")
  @Post("mfa/setup")
  @HttpCode(HttpStatus.OK)
  startMfa(@CurrentAuth() auth: AuthContext): Promise<MfaSetupResponse> {
    return this.auth.startMfaSetup(auth);
  }

  @Authenticated()
  @AllowRestricted("mfa_setup")
  @Throttle(STRICT)
  @Post("mfa/enable")
  @HttpCode(HttpStatus.OK)
  enableMfa(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(mfaEnableSchema)) body: z.output<typeof mfaEnableSchema>) {
    return this.auth.enableMfa(auth, body.code);
  }

  @Authenticated()
  @Throttle(STRICT)
  @Post("mfa/disable")
  @HttpCode(HttpStatus.OK)
  disableMfa(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(mfaDisableSchema)) body: z.output<typeof mfaDisableSchema>): Promise<Me> {
    return this.auth.disableMfa(auth, body.password, body.code);
  }

  @Authenticated()
  @Throttle(STRICT)
  @Post("mfa/recovery-codes")
  @HttpCode(HttpStatus.OK)
  async recoveryCodes(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(passwordConfirmSchema)) body: z.output<typeof passwordConfirmSchema>): Promise<RecoveryCodesResponse> {
    return { recoveryCodes: await this.auth.regenerateRecoveryCodes(auth, body.password) };
  }

  @Authenticated()
  @Get("mfa/recovery-codes")
  async recoveryCodesLeft(@CurrentAuth() auth: AuthContext): Promise<{ remaining: number }> {
    return { remaining: await this.auth.recoveryCodesLeft(auth.user.id) };
  }

  @Authenticated()
  @Get("sessions")
  listSessions(@CurrentAuth() auth: AuthContext): Promise<SessionInfo[]> {
    return this.sessions.list(auth.user.id, auth.sessionId);
  }

  @Authenticated()
  @Delete("sessions/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const own = (await this.sessions.list(auth.user.id)).some((s) => s.id === id);
    if (!own) throw new ForbiddenException({ message: "That session doesn't belong to you.", code: "forbidden" });
    await this.sessions.revoke(id, auth.sessionId === id ? "logout" : "revoked_by_user");
    await this.audit.record({ action: "auth.session_revoked", entityType: "session", entityId: id });
  }

  @Authenticated()
  @Post("sessions/revoke-others")
  @HttpCode(HttpStatus.OK)
  async revokeOthers(@CurrentAuth() auth: AuthContext): Promise<{ revoked: number }> {
    const revoked = await this.sessions.revokeAllForUser(auth.user.id, "revoked_by_user", auth.sessionId);
    await this.audit.record({ action: "auth.sessions_revoked", entityType: "user", entityId: auth.user.id, meta: { revoked } });
    return { revoked };
  }
}
