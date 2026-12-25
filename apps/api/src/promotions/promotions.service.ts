import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { businessToday, type PromotionOffer, type promotionSchema, type PromotionStatus, type PromotionSummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { rethrowUnique } from "../catalog/mappers.js";
import type { Prisma, Promotion } from "../generated/prisma/client.js";
import { dbDate, isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";

type Tx = Prisma.TransactionClient;
type Input = z.output<typeof promotionSchema>;

const DUPLICATE = { code: "Another promotion already uses this code." };
const PROMOTION_LOCK_NAMESPACE = 7_310_004;
const usedBy = { where: { refunds: { none: { kind: "void" } } } } satisfies Prisma.PromotionCountOutputTypeCountSalesArgs;

const toOffer = (p: Promotion): PromotionOffer => ({ id: p.id, name: p.name, code: p.code, kind: p.kind, value: p.value, scope: p.scope, minSpend: p.minSpend });

function statusOf(p: Promotion, used: number): PromotionStatus {
  const today = businessToday();
  if (p.archivedAt) return "archived";
  if (isoDate(p.endsOn) < today) return "ended";
  if (p.usageLimit !== null && used >= p.usageLimit) return "used_up";
  return isoDate(p.startsOn) > today ? "scheduled" : "active";
}

const data = (input: Input) => ({ ...input, startsOn: dbDate(input.startsOn), endsOn: dbDate(input.endsOn) });

@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private used(tx: Tx, id: string) {
    return tx.sale.count({ where: { promotionId: id, ...usedBy.where } });
  }

  private async summary(p: Promotion, tx: Tx = this.prisma): Promise<PromotionSummary> {
    const used = await this.used(tx, p.id);
    return { ...toOffer(p), startsOn: isoDate(p.startsOn), endsOn: isoDate(p.endsOn), usageLimit: p.usageLimit, used, status: statusOf(p, used) };
  }

  async list(archived: boolean): Promise<PromotionSummary[]> {
    const rows = await this.prisma.promotion.findMany({ where: { archivedAt: archived ? { not: null } : null }, include: { _count: { select: { sales: usedBy } } }, orderBy: { createdAt: "desc" }, take: 200 });
    return rows.map((p) => ({ ...toOffer(p), startsOn: isoDate(p.startsOn), endsOn: isoDate(p.endsOn), usageLimit: p.usageLimit, used: p._count.sales, status: statusOf(p, p._count.sales) }));
  }

  /** Promotions that apply by themselves, without a coupon code. */
  async automatic(): Promise<PromotionOffer[]> {
    const today = dbDate(businessToday());
    const rows = await this.prisma.promotion.findMany({ where: { archivedAt: null, code: null, startsOn: { lte: today }, endsOn: { gte: today } }, include: { _count: { select: { sales: usedBy } } } });
    return rows.filter((p) => statusOf(p, p._count.sales) === "active").map(toOffer);
  }

  async coupon(code: string): Promise<PromotionOffer> {
    const promotion = await this.prisma.promotion.findUnique({ where: { code } });
    if (!promotion || statusOf(promotion, await this.used(this.prisma, promotion.id)) !== "active") {
      throw new NotFoundException({ message: "That coupon isn't valid.", code: "bad_coupon" });
    }
    return toOffer(promotion);
  }

  async redeem(tx: Tx, input: { id: string; code: string | null }): Promise<PromotionOffer> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PROMOTION_LOCK_NAMESPACE}::int, hashtext(${input.id}))`;
    const promotion = await tx.promotion.findUnique({ where: { id: input.id } });
    const matches = promotion && (promotion.code === null || promotion.code === input.code);
    if (!matches || statusOf(promotion, await this.used(tx, promotion.id)) !== "active") {
      throw new BadRequestException({ message: "That promotion or coupon is no longer valid.", code: "bad_promotion" });
    }
    return toOffer(promotion);
  }

  private async find(id: string) {
    const promotion = await this.prisma.promotion.findUnique({ where: { id } });
    if (!promotion) throw new NotFoundException({ message: "Promotion not found.", code: "not_found" });
    return promotion;
  }

  async create(input: Input): Promise<PromotionSummary> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const promotion = await tx.promotion.create({ data: data(input) });
        await this.audit.record({ action: "promotion.create", entityType: "promotion", entityId: promotion.id, after: input }, tx);
        return this.summary(promotion, tx);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async update(id: string, input: Input): Promise<PromotionSummary> {
    const before = await this.summary(await this.find(id));
    try {
      return await this.prisma.$transaction(async (tx) => {
        const promotion = await tx.promotion.update({ where: { id }, data: data(input) });
        await this.audit.record({ action: "promotion.update", entityType: "promotion", entityId: id, before, after: input }, tx);
        return this.summary(promotion, tx);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async setArchived(id: string, archived: boolean): Promise<PromotionSummary> {
    await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      const promotion = await tx.promotion.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await this.audit.record({ action: archived ? "promotion.archive" : "promotion.restore", entityType: "promotion", entityId: id }, tx);
      return this.summary(promotion, tx);
    });
  }
}
