import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { createUserSchema, updateUserSchema, userListQuerySchema, type TemporaryPasswordResponse, type UserDetail, type UserSummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { AuthUser } from "../auth/auth.types.js";
import { SessionService, toAuthUser, userWithRoles } from "../auth/session.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { temporaryPassword } from "../security/crypto.service.js";
import { PasswordService } from "../security/password.service.js";
import { assertCanGrant } from "../roles/escalation.js";

type UserRow = Prisma.UserGetPayload<{ include: typeof userWithRoles }>;

function isLocked(user: { lockedUntil: Date | null }) {
  return !!user.lockedUntil && user.lockedUntil.getTime() > Date.now();
}

function toSummary(user: UserRow): UserSummary {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    status: user.status,
    roles: user.roles.map(({ role }) => ({ id: role.id, name: role.name, isOwner: role.isOwner })),
    mfaEnabled: user.mfaEnabledAt !== null,
    locked: isLocked(user),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

function snapshot(user: UserSummary) {
  return { email: user.email, fullName: user.fullName, phone: user.phone, status: user.status, roles: user.roles.map((r) => r.name) };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  private async find(id: string): Promise<UserRow> {
    const user = await this.prisma.user.findUnique({ where: { id }, include: userWithRoles });
    if (!user) throw new NotFoundException({ message: "User not found.", code: "not_found" });
    return user;
  }

  private async detail(user: UserRow): Promise<UserDetail> {
    return {
      ...toSummary(user),
      mustChangePassword: user.mustChangePassword,
      failedLoginCount: user.failedLoginCount,
      lockedUntil: user.lockedUntil?.toISOString() ?? null,
      passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
      activeSessions: await this.sessions.countActive(user.id),
    };
  }

  private assertCanManage(actor: AuthUser, target: UserRow) {
    const targetAuth = toAuthUser(target);
    if (targetAuth.isOwner && !actor.isOwner) {
      throw new ForbiddenException({ message: "Only an owner can manage another owner.", code: "owner_only" });
    }
    if (!actor.isOwner && targetAuth.permissionSet.has("users.manage")) {
      throw new ForbiddenException({ message: "Only an owner can manage accounts that can manage users themselves.", code: "owner_only" });
    }
    assertCanGrant(actor, targetAuth.permissions, "manage a user who has");
  }

  private async rolesFor(actor: AuthUser, roleIds: string[]) {
    const roles = await this.prisma.role.findMany({ where: { id: { in: roleIds } }, include: { permissions: { select: { permission: true } } } });
    if (roles.length !== new Set(roleIds).size) throw new BadRequestException({ message: "One of the selected roles no longer exists.", code: "unknown_role" });
    if (roles.some((r) => r.isOwner) && !actor.isOwner) throw new ForbiddenException({ message: "Only an owner can give someone the Owner role.", code: "owner_only" });
    const granted = roles.flatMap((r) => r.permissions.map((p) => p.permission));
    if (!actor.isOwner && granted.includes("users.manage")) throw new ForbiddenException({ message: "Only an owner can give someone a role that manages users.", code: "owner_only" });
    assertCanGrant(actor, granted, "assign roles with");
    return roles;
  }

  private async assertNotLastOwner(userId: string) {
    const others = await this.prisma.user.count({
      where: { id: { not: userId }, status: "active", roles: { some: { role: { isOwner: true } } } },
    });
    if (others === 0) throw new BadRequestException({ message: "This is the last active owner. Make someone else an owner first.", code: "last_owner" });
  }

  async list(query: z.output<typeof userListQuerySchema>): Promise<UserSummary[]> {
    const users = await this.prisma.user.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? { OR: [{ fullName: { contains: query.search, mode: "insensitive" } }, { email: { contains: query.search, mode: "insensitive" } }, { phone: { contains: query.search } }] }
          : {}),
      },
      include: userWithRoles,
      orderBy: [{ status: "asc" }, { fullName: "asc" }],
    });
    return users.map(toSummary);
  }

  async get(id: string): Promise<UserDetail> {
    return this.detail(await this.find(id));
  }

  async create(actor: AuthUser, input: z.output<typeof createUserSchema>): Promise<TemporaryPasswordResponse> {
    await this.rolesFor(actor, input.roleIds);
    const password = temporaryPassword();
    const passwordHash = await this.passwords.hash(password);
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: input.email,
            fullName: input.fullName,
            phone: input.phone ?? null,
            passwordHash,
            mustChangePassword: true,
            createdById: actor.id,
            roles: { create: input.roleIds.map((roleId) => ({ roleId })) },
          },
          include: userWithRoles,
        });
        await this.audit.record({ action: "user.create", entityType: "user", entityId: created.id, after: snapshot(toSummary(created)) }, tx);
        return created;
      });
      return { user: await this.detail(user), temporaryPassword: password };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException({ message: "A user with this email already exists.", code: "duplicate_email" });
      }
      throw error;
    }
  }

  async update(actor: AuthUser, id: string, input: z.output<typeof updateUserSchema>): Promise<UserDetail> {
    const target = await this.find(id);
    this.assertCanManage(actor, target);
    const before = toSummary(target);
    const wasOwner = before.roles.some((r) => r.isOwner);

    if (input.status && input.status !== before.status && !actor.isOwner) throw new ForbiddenException({ message: "Only an owner can disable or re-enable accounts.", code: "owner_only" });
    if (input.status === "disabled" && id === actor.id) throw new BadRequestException({ message: "You can't disable your own account.", code: "self" });
    if (input.roleIds) {
      const roles = await this.rolesFor(actor, input.roleIds);
      if (wasOwner && !roles.some((r) => r.isOwner)) await this.assertNotLastOwner(id);
    }
    if (input.status === "disabled" && wasOwner) await this.assertNotLastOwner(id);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (input.roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: input.roleIds.map((roleId) => ({ userId: id, roleId })) });
      }
      const row = await tx.user.update({
        where: { id },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.status ? { status: input.status } : {}),
        },
        include: userWithRoles,
      });
      if (input.status === "disabled" && before.status !== "disabled") await this.sessions.revokeAllForUser(id, "user_disabled", undefined, tx);
      await this.audit.record({ action: "user.update", entityType: "user", entityId: id, before: snapshot(before), after: snapshot(toSummary(row)) }, tx);
      return row;
    });
    return this.detail(updated);
  }

  async resetPassword(actor: AuthUser, id: string): Promise<TemporaryPasswordResponse> {
    const target = await this.find(id);
    if (id === actor.id) throw new BadRequestException({ message: "Change your own password from your account page.", code: "self" });
    this.assertCanManage(actor, target);
    const password = temporaryPassword();
    const passwordHash = await this.passwords.hash(password);
    const user = await this.prisma.$transaction(async (tx) => {
      await tx.passwordHistory.create({ data: { userId: id, hash: target.passwordHash } });
      const row = await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
        include: userWithRoles,
      });
      await this.sessions.revokeAllForUser(id, "password_reset", undefined, tx);
      await this.audit.record({ action: "user.password_reset", entityType: "user", entityId: id }, tx);
      return row;
    });
    return { user: await this.detail(user), temporaryPassword: password };
  }

  async unlock(actor: AuthUser, id: string): Promise<UserDetail> {
    const target = await this.find(id);
    this.assertCanManage(actor, target);
    const user = await this.prisma.$transaction(async (tx) => {
      const row = await tx.user.update({ where: { id }, data: { failedLoginCount: 0, lockedUntil: null }, include: userWithRoles });
      await this.audit.record({ action: "user.unlock", entityType: "user", entityId: id, meta: { failedLoginCount: target.failedLoginCount } }, tx);
      return row;
    });
    return this.detail(user);
  }

  async resetMfa(actor: AuthUser, id: string): Promise<UserDetail> {
    const target = await this.find(id);
    if (id === actor.id) throw new BadRequestException({ message: "Manage your own two-step sign-in from your account page.", code: "self" });
    this.assertCanManage(actor, target);
    const user = await this.prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id },
        data: { mfaSecretEnc: null, mfaPendingEnc: null, mfaEnabledAt: null, mfaLastStep: null },
        include: userWithRoles,
      });
      await tx.recoveryCode.deleteMany({ where: { userId: id } });
      await this.sessions.revokeAllForUser(id, "mfa_reset", undefined, tx);
      await this.audit.record({ action: "user.mfa_reset", entityType: "user", entityId: id }, tx);
      return row;
    });
    return this.detail(user);
  }

  async revokeSessions(actor: AuthUser, id: string): Promise<{ revoked: number }> {
    const target = await this.find(id);
    if (id === actor.id) throw new BadRequestException({ message: "Manage your own sessions from your account page.", code: "self" });
    this.assertCanManage(actor, target);
    const revoked = await this.sessions.revokeAllForUser(id, "revoked_by_admin");
    await this.audit.record({ action: "user.sessions_revoked", entityType: "user", entityId: id, meta: { revoked } });
    return { revoked };
  }
}
