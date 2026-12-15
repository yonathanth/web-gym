import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ALL_PERMISSIONS, isPermission, roleSchema, type Permission, type RoleSummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { AuthUser } from "../auth/auth.types.js";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { assertCanGrant } from "./escalation.js";

type RoleInput = z.output<typeof roleSchema>;

const roleInclude = { permissions: { select: { permission: true } }, _count: { select: { users: true } } } satisfies Prisma.RoleInclude;
type RoleRow = Prisma.RoleGetPayload<{ include: typeof roleInclude }>;

function toSummary(role: RoleRow): RoleSummary {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    isOwner: role.isOwner,
    isSystem: role.isSystem,
    permissions: role.isOwner ? [...ALL_PERMISSIONS] : role.permissions.map((p) => p.permission).filter(isPermission).sort(),
    userCount: role._count.users,
    updatedAt: role.updatedAt.toISOString(),
  };
}

function snapshot(role: RoleSummary) {
  return { name: role.name, description: role.description, permissions: role.permissions };
}

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<RoleSummary[]> {
    const roles = await this.prisma.role.findMany({ include: roleInclude, orderBy: [{ isOwner: "desc" }, { name: "asc" }] });
    return roles.map(toSummary);
  }

  async get(id: string): Promise<RoleSummary> {
    const role = await this.prisma.role.findUnique({ where: { id }, include: roleInclude });
    if (!role) throw new NotFoundException({ message: "Role not found.", code: "not_found" });
    return toSummary(role);
  }

  private uniqueName(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException({ message: "A role with this name already exists.", code: "duplicate_name" });
    }
    throw error;
  }

  async create(actor: AuthUser, input: RoleInput): Promise<RoleSummary> {
    assertCanGrant(actor, input.permissions);
    try {
      const role = await this.prisma.$transaction(async (tx) => {
        const created = await tx.role.create({
          data: { name: input.name, description: input.description, permissions: { create: input.permissions.map((permission) => ({ permission })) } },
          include: roleInclude,
        });
        const summary = toSummary(created);
        await this.audit.record({ action: "role.create", entityType: "role", entityId: created.id, after: snapshot(summary) }, tx);
        return summary;
      });
      return role;
    } catch (error) {
      this.uniqueName(error);
    }
  }

  async update(actor: AuthUser, id: string, input: RoleInput): Promise<RoleSummary> {
    const before = await this.get(id);
    if (before.isOwner) throw new ForbiddenException({ message: "The Owner role always has every permission and can't be changed.", code: "owner_role" });
    assertCanGrant(actor, before.permissions, "edit a role that has");
    assertCanGrant(actor, input.permissions);

    const added = input.permissions.filter((p) => !before.permissions.includes(p));
    const removed = before.permissions.filter((p) => !input.permissions.includes(p as Permission));
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        const updated = await tx.role.update({
          where: { id },
          data: { name: input.name, description: input.description, permissions: { create: input.permissions.map((permission) => ({ permission })) } },
          include: roleInclude,
        });
        const after = toSummary(updated);
        await this.audit.record({ action: "role.update", entityType: "role", entityId: id, before: snapshot(before), after: snapshot(after), meta: { added, removed } }, tx);
        return after;
      });
    } catch (error) {
      this.uniqueName(error);
    }
  }

  async remove(actor: AuthUser, id: string): Promise<void> {
    const role = await this.get(id);
    if (role.isOwner || role.isSystem) throw new ForbiddenException({ message: "Built-in roles can't be deleted.", code: "system_role" });
    assertCanGrant(actor, role.permissions, "delete a role that has");
    if (role.userCount > 0) {
      throw new BadRequestException({ message: `Move the ${role.userCount} user${role.userCount === 1 ? "" : "s"} with this role to another role first.`, code: "role_in_use" });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id } });
      await this.audit.record({ action: "role.delete", entityType: "role", entityId: id, before: snapshot(role) }, tx);
    });
  }
}
