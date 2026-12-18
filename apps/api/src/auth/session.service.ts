import { Injectable } from "@nestjs/common";
import { ALL_PERMISSIONS, isPermission, requiresMfa, type Permission, type SessionInfo } from "@gym/shared";
import { AuditService } from "../audit/audit.service.js";
import { requestContext } from "../common/request-context.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { randomToken, sha256 } from "../security/crypto.service.js";
import { SECURITY_POLICY } from "../security/policy.js";
import { SettingsService } from "../settings/settings.service.js";
import type { AuthUser } from "./auth.types.js";

export type SessionTokens = { access: string; refresh: string; expiresAt: Date };

export const userWithRoles = {
  roles: { include: { role: { include: { permissions: { select: { permission: true } } } } } },
} satisfies Prisma.UserInclude;

type UserWithRoles = Prisma.UserGetPayload<{ include: typeof userWithRoles }>;

export type MfaPolicy = { mfaForAll: boolean; mfaForAdmins: boolean };

export function toAuthUser(user: UserWithRoles, policy: MfaPolicy = { mfaForAll: false, mfaForAdmins: false }): AuthUser {
  const roles = user.roles.map(({ role }) => ({ id: role.id, name: role.name, isOwner: role.isOwner }));
  const isOwner = roles.some((r) => r.isOwner);
  const permissions: Permission[] = isOwner
    ? [...ALL_PERMISSIONS]
    : [...new Set(user.roles.flatMap(({ role }) => role.permissions.map((p) => p.permission)).filter(isPermission))].sort();
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    mfaEnabled: user.mfaEnabledAt !== null,
    mustChangePassword: user.mustChangePassword,
    roles,
    isOwner,
    permissions,
    permissionSet: new Set(permissions),
    mfaRequired: policy.mfaForAll || (policy.mfaForAdmins && requiresMfa(permissions)),
  };
}

type SessionTimes = { revokedAt: Date | null; expiresAt: Date; lastSeenAt: Date; createdAt: Date };

function alive(policy: { sessionIdleMinutes: number; sessionMaxHours: number }, session: SessionTimes, now: number) {
  return (
    !session.revokedAt &&
    session.expiresAt.getTime() > now &&
    session.createdAt.getTime() + policy.sessionMaxHours * 3_600_000 > now &&
    session.lastSeenAt.getTime() + policy.sessionIdleMinutes * 60_000 > now
  );
}

export type RefreshResult = { kind: "rotated"; tokens: SessionTokens } | { kind: "grace" } | { kind: "invalid" };

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  private issue(expiresAt: Date) {
    const access = randomToken();
    const refresh = randomToken();
    const now = Date.now();
    return {
      tokens: { access, refresh, expiresAt },
      data: {
        accessHash: sha256(access),
        refreshHash: sha256(refresh),
        accessExpiresAt: new Date(Math.min(now + SECURITY_POLICY.accessTokenTtlMs, expiresAt.getTime())),
      },
    };
  }

  async create(userId: string, mfaVerified: boolean, tx?: Prisma.TransactionClient): Promise<{ id: string; tokens: SessionTokens }> {
    const ctx = requestContext();
    const { sessionMaxHours } = await this.settings.security();
    const expiresAt = new Date(Date.now() + sessionMaxHours * 3_600_000);
    const { tokens, data } = this.issue(expiresAt);
    const session = await (tx ?? this.prisma).session.create({
      data: { ...data, userId, mfaVerified, expiresAt, ip: ctx.ip, userAgent: ctx.userAgent },
      select: { id: true },
    });
    return { id: session.id, tokens };
  }

  private async isAlive(session: SessionTimes, now: number) {
    return alive(await this.settings.security(), session, now);
  }

  async authenticate(accessToken: string): Promise<{ sessionId: string; user: AuthUser } | null> {
    const now = Date.now();
    const session = await this.prisma.session.findUnique({
      where: { accessHash: sha256(accessToken) },
      include: { user: { include: userWithRoles } },
    });
    if (!session || !(await this.isAlive(session, now)) || session.accessExpiresAt.getTime() <= now) return null;
    if (session.user.status !== "active") return null;
    if (session.user.mfaEnabledAt && !session.mfaVerified) return null;

    if (now - session.lastSeenAt.getTime() > SECURITY_POLICY.lastSeenWriteIntervalMs) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } });
    }
    return { sessionId: session.id, user: toAuthUser(session.user, await this.settings.security()) };
  }

  async refresh(refreshToken: string): Promise<RefreshResult> {
    const now = Date.now();
    const hash = sha256(refreshToken);
    const session = await this.prisma.session.findUnique({ where: { refreshHash: hash }, include: { user: { select: { status: true } } } });

    if (session) {
      if (!(await this.isAlive(session, now)) || session.user.status !== "active") return { kind: "invalid" };
      const { tokens, data } = this.issue(session.expiresAt);
      const updated = await this.prisma.session.updateMany({
        where: { id: session.id, refreshHash: hash, revokedAt: null },
        data: { ...data, prevRefreshHash: hash, rotatedAt: new Date(now), lastSeenAt: new Date(now) },
      });
      return updated.count === 1 ? { kind: "rotated", tokens } : { kind: "grace" };
    }

    const previous = await this.prisma.session.findUnique({ where: { prevRefreshHash: hash } });
    if (!previous || previous.revokedAt) return { kind: "invalid" };
    if (now - previous.rotatedAt.getTime() <= SECURITY_POLICY.refreshGraceMs) return { kind: "grace" };

    await this.revoke(previous.id, "refresh_token_reuse");
    await this.audit.record({
      action: "auth.refresh_reuse",
      entityType: "session",
      entityId: previous.id,
      actorId: previous.userId,
      meta: { note: "An old refresh token was used again; the session was revoked." },
    });
    return { kind: "invalid" };
  }

  async revoke(sessionId: string, reason: string, tx?: Prisma.TransactionClient) {
    await (tx ?? this.prisma).session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  }

  async revokeByToken(token: { access?: string; refresh?: string }, reason: string): Promise<string | null> {
    const or: Prisma.SessionWhereInput[] = [];
    if (token.access) or.push({ accessHash: sha256(token.access) });
    if (token.refresh) or.push({ refreshHash: sha256(token.refresh) });
    if (!or.length) return null;
    const session = await this.prisma.session.findFirst({ where: { OR: or, revokedAt: null }, select: { id: true, userId: true } });
    if (!session) return null;
    await this.revoke(session.id, reason);
    return session.userId;
  }

  async revokeAllForUser(userId: string, reason: string, exceptSessionId?: string, tx?: Prisma.TransactionClient): Promise<number> {
    const result = await (tx ?? this.prisma).session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  async list(userId: string, currentSessionId?: string): Promise<SessionInfo[]> {
    const now = Date.now();
    const sessions = await this.prisma.session.findMany({ where: { userId, revokedAt: null, expiresAt: { gt: new Date(now) } }, orderBy: { lastSeenAt: "desc" } });
    const policy = await this.settings.security();
    return sessions
      .filter((s) => alive(policy, s, now))
      .map((s) => ({
        id: s.id,
        current: s.id === currentSessionId,
        ip: s.ip,
        userAgent: s.userAgent,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      }));
  }

  async countActive(userId: string): Promise<number> {
    return (await this.list(userId)).length;
  }
}
