import { Injectable, NotFoundException } from "@nestjs/common";
import { businessToday, type passProductSchema, type PassProductSummary, type planSchema, type PlanSummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { rethrowUnique } from "../catalog/mappers.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { dbDate } from "./status.js";

type PlanInput = z.output<typeof planSchema>;
type PassInput = z.output<typeof passProductSchema>;

@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async listPlans(includeArchived: boolean): Promise<PlanSummary[]> {
    const today = dbDate(businessToday());
    const plans = await this.prisma.membershipPlan.findMany({
      where: includeArchived ? {} : { archivedAt: null },
      include: { _count: { select: { memberships: { where: { state: "active", endDate: { gte: today } } } } } },
      orderBy: [{ kind: "asc" }, { price: "asc" }],
    });
    return plans.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      kind: p.kind,
      maxMembers: p.maxMembers,
      durationValue: p.durationValue,
      durationUnit: p.durationUnit,
      price: p.price,
      taxRateBp: p.taxRateBp,
      priceIncludesTax: p.priceIncludesTax,
      access: p.access,
      maxFreezeDays: p.maxFreezeDays,
      archived: p.archivedAt !== null,
      activeCount: p._count.memberships,
    }));
  }

  async getPlan(id: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException({ message: "Plan not found.", code: "not_found" });
    return plan;
  }

  async savePlan(id: string | null, input: PlanInput) {
    const before = id ? await this.getPlan(id) : null;
    const taxRateBp = input.taxRateBp ?? (id ? undefined : await this.settings.defaultVatBp());
    try {
      return await this.prisma.$transaction(async (tx) => {
        const plan = id ? await tx.membershipPlan.update({ where: { id }, data: input }) : await tx.membershipPlan.create({ data: { ...input, taxRateBp } });
        await this.audit.record(
          {
            action: !before ? "plan.create" : before.price !== plan.price ? "plan.price_change" : "plan.update",
            entityType: "plan",
            entityId: plan.id,
            before: before ? { ...before, createdAt: undefined, updatedAt: undefined } : undefined,
            after: input,
          },
          tx,
        );
        return plan;
      });
    } catch (error) {
      rethrowUnique(error, { name: "A plan with this name already exists." });
    }
  }

  async setPlanArchived(id: string, archived: boolean) {
    await this.getPlan(id);
    return this.prisma.$transaction(async (tx) => {
      const plan = await tx.membershipPlan.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await this.audit.record({ action: archived ? "plan.archive" : "plan.restore", entityType: "plan", entityId: id }, tx);
      return plan;
    });
  }

  async listPasses(includeArchived: boolean): Promise<PassProductSummary[]> {
    const passes = await this.prisma.passProduct.findMany({
      where: includeArchived ? {} : { archivedAt: null },
      include: { _count: { select: { passes: true } } },
      orderBy: [{ area: "asc" }, { price: "asc" }],
    });
    return passes.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      area: p.area,
      price: p.price,
      taxRateBp: p.taxRateBp,
      priceIncludesTax: p.priceIncludesTax,
      validityDays: p.validityDays,
      entries: p.entries,
      archived: p.archivedAt !== null,
      issuedCount: p._count.passes,
    }));
  }

  async getPass(id: string) {
    const pass = await this.prisma.passProduct.findUnique({ where: { id } });
    if (!pass) throw new NotFoundException({ message: "Day pass type not found.", code: "not_found" });
    return pass;
  }

  async savePass(id: string | null, input: PassInput) {
    const before = id ? await this.getPass(id) : null;
    const taxRateBp = input.taxRateBp ?? (id ? undefined : await this.settings.defaultVatBp());
    try {
      return await this.prisma.$transaction(async (tx) => {
        const pass = id ? await tx.passProduct.update({ where: { id }, data: input }) : await tx.passProduct.create({ data: { ...input, taxRateBp } });
        await this.audit.record(
          {
            action: !before ? "pass_product.create" : before.price !== pass.price ? "pass_product.price_change" : "pass_product.update",
            entityType: "pass_product",
            entityId: pass.id,
            before: before ? { ...before, createdAt: undefined, updatedAt: undefined } : undefined,
            after: input,
          },
          tx,
        );
        return pass;
      });
    } catch (error) {
      rethrowUnique(error, { name: "A day pass with this name already exists." });
    }
  }

  async setPassArchived(id: string, archived: boolean) {
    await this.getPass(id);
    return this.prisma.$transaction(async (tx) => {
      const pass = await tx.passProduct.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await this.audit.record({ action: archived ? "pass_product.archive" : "pass_product.restore", entityType: "pass_product", entityId: id }, tx);
      return pass;
    });
  }
}
