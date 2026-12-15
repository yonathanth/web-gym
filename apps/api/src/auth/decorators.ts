import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Permission, SessionRestriction } from "@gym/shared";
import type { AuthContext } from "./auth.types.js";

export const ACCESS_KEY = "gym:access";
export const RESTRICTED_KEY = "gym:allow-restricted";

export type AccessRule = { kind: "public" } | { kind: "authenticated" } | { kind: "permission"; all: Permission[] } | { kind: "any"; any: Permission[] };

export const Public = () => SetMetadata(ACCESS_KEY, { kind: "public" } satisfies AccessRule);
export const Authenticated = () => SetMetadata(ACCESS_KEY, { kind: "authenticated" } satisfies AccessRule);
export const RequirePermission = (...all: [Permission, ...Permission[]]) => SetMetadata(ACCESS_KEY, { kind: "permission", all } satisfies AccessRule);
export const RequireAnyPermission = (...any: [Permission, ...Permission[]]) => SetMetadata(ACCESS_KEY, { kind: "any", any } satisfies AccessRule);

export const AllowRestricted = (...restrictions: SessionRestriction[]) => SetMetadata(RESTRICTED_KEY, restrictions);

export const CurrentAuth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<{ auth?: AuthContext }>().auth;
  if (!auth) throw new Error("CurrentAuth used on a route without authentication");
  return auth;
});
