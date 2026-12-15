import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { SessionRestriction } from "@gym/shared";
import type { Request } from "express";
import { requestContext } from "../common/request-context.js";
import { AUTH_COOKIES } from "./auth.constants.js";
import { restrictionsFor } from "./auth.service.js";
import type { AuthContext } from "./auth.types.js";
import type { AuthCookies } from "./cookies.js";
import { ACCESS_KEY, type AccessRule, RESTRICTED_KEY } from "./decorators.js";
import { SessionService } from "./session.service.js";

const RESTRICTION_MESSAGES: Record<SessionRestriction, string> = {
  password_change: "Change your password to continue.",
  mfa_setup: "Set up two-step sign-in to continue.",
};

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    @Inject(AUTH_COOKIES) private readonly cookies: AuthCookies,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_KEY, targets);
    if (!rule) throw new ForbiddenException({ message: "This action is not available.", code: "no_access_rule" });
    if (rule.kind === "public") return true;

    const req = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const token = this.cookies.read(req, "access");
    const session = token ? await this.sessions.authenticate(token) : null;
    if (!session) throw new UnauthorizedException({ message: "Please sign in.", code: "unauthenticated" });

    const restrictions = restrictionsFor(session.user);
    req.auth = { ...session, restrictions };
    requestContext().actorId = session.user.id;

    const allowed = this.reflector.getAllAndOverride<SessionRestriction[] | undefined>(RESTRICTED_KEY, targets) ?? [];
    const blocking = restrictions.find((r) => !allowed.includes(r));
    if (blocking) throw new ForbiddenException({ message: RESTRICTION_MESSAGES[blocking], code: blocking });

    const permissions = session.user.permissionSet;
    if (rule.kind === "permission" && !rule.all.every((p) => permissions.has(p))) {
      throw new ForbiddenException({ message: "You don't have permission to do this.", code: "forbidden" });
    }
    if (rule.kind === "any" && !rule.any.some((p) => permissions.has(p))) {
      throw new ForbiddenException({ message: "You don't have permission to do this.", code: "forbidden" });
    }
    return true;
  }
}
