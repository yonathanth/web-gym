import type { CookieOptions, Request, Response } from "express";

export type CookieNames = { access: string; refresh: string; csrf: string; mfa: string };

export function cookieNames(secure: boolean): CookieNames {
  const prefix = secure ? "__Host-" : "";
  return { access: `${prefix}gym_at`, refresh: `${prefix}gym_rt`, csrf: `${prefix}gym_csrf`, mfa: `${prefix}gym_mfa` };
}

export class AuthCookies {
  readonly names: CookieNames;

  constructor(private readonly secure: boolean) {
    this.names = cookieNames(secure);
  }

  private options(expires: Date | undefined, httpOnly = true): CookieOptions {
    return { httpOnly, secure: this.secure, sameSite: "strict", path: "/", expires };
  }

  read(req: Request, name: keyof CookieNames): string | undefined {
    const value = (req.cookies as Record<string, unknown> | undefined)?.[this.names[name]];
    return typeof value === "string" && value.length > 0 && value.length < 200 ? value : undefined;
  }

  setSession(res: Response, tokens: { access: string; refresh: string; expiresAt: Date }) {
    res.cookie(this.names.access, tokens.access, this.options(tokens.expiresAt));
    res.cookie(this.names.refresh, tokens.refresh, this.options(tokens.expiresAt));
  }

  clearSession(res: Response) {
    res.clearCookie(this.names.access, this.options(undefined));
    res.clearCookie(this.names.refresh, this.options(undefined));
  }

  setCsrf(res: Response, token: string) {
    res.cookie(this.names.csrf, token, this.options(undefined, false));
  }

  setMfa(res: Response, token: string, expiresAt: Date) {
    res.cookie(this.names.mfa, token, this.options(expiresAt));
  }

  clearMfa(res: Response) {
    res.clearCookie(this.names.mfa, this.options(undefined));
  }
}
