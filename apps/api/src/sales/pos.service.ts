import { Injectable } from "@nestjs/common";
import { formatDuration, formatMemberNumber, formatMembershipNumber, type PendingMembership, type PosCatalog } from "@gym/shared";
import type { Prisma } from "../generated/prisma/client.js";
import { isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { PromotionsService } from "../promotions/promotions.service.js";
import { SettingsService } from "../settings/settings.service.js";

@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly promotions: PromotionsService,
  ) {}

  async catalog(): Promise<PosCatalog> {
    const [products, passes, plans, approvalThreshold, promotions] = await Promise.all([
      this.prisma.product.findMany({ where: { archivedAt: null }, include: { category: { select: { name: true } } }, orderBy: { name: "asc" } }),
      this.prisma.passProduct.findMany({ where: { archivedAt: null }, orderBy: { price: "asc" } }),
      this.prisma.membershipPlan.findMany({ where: { archivedAt: null }, orderBy: [{ kind: "asc" }, { price: "asc" }] }),
      this.settings.approvalThreshold(),
      this.promotions.automatic(),
    ]);
    return {
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        category: p.category?.name ?? null,
        unit: p.unit,
        price: p.sellPrice,
        taxRateBp: p.taxRateBp,
        exciseRateBp: p.exciseRateBp,
        priceIncludesTax: p.priceIncludesTax,
        trackStock: p.trackStock,
        onHand: p.onHand,
      })),
      passes: passes.map((p) => ({ id: p.id, name: p.name, area: p.area, price: p.price, taxRateBp: p.taxRateBp, priceIncludesTax: p.priceIncludesTax, validityDays: p.validityDays, entries: p.entries })),
      plans: plans.map((p) => ({ id: p.id, name: p.name, kind: p.kind, maxMembers: p.maxMembers, price: p.price, taxRateBp: p.taxRateBp, priceIncludesTax: p.priceIncludesTax, durationLabel: formatDuration(p.durationValue, p.durationUnit) })),
      approvalThreshold,
      promotions,
    };
  }

  async pendingMemberships(search?: string, memberId?: string): Promise<PendingMembership[]> {
    const digits = search?.replace(/\D/g, "").slice(0, 9);
    const owner: Prisma.MemberWhereInput | undefined = search
      ? { OR: [{ fullName: { contains: search, mode: "insensitive" } }, ...(digits ? [{ memberNumber: Number(digits) }, { phone: { contains: digits } }] : [])] }
      : undefined;
    const rows = await this.prisma.membership.findMany({
      where: {
        state: "pending_payment",
        ...(memberId ? { ownerId: memberId } : {}),
        ...(owner ? { OR: [{ owner }, ...(digits ? [{ number: Number(digits) }] : [])] } : {}),
      },
      include: { owner: { select: { id: true, fullName: true, memberNumber: true } }, plan: { select: { taxRateBp: true, priceIncludesTax: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    return rows.map((m) => ({
      id: m.id,
      number: formatMembershipNumber(m.number),
      planName: m.planName,
      price: m.price,
      taxRateBp: m.plan.taxRateBp,
      priceIncludesTax: m.plan.priceIncludesTax,
      startDate: isoDate(m.startDate),
      endDate: isoDate(m.endDate),
      owner: { id: m.owner.id, fullName: m.owner.fullName, memberNumber: formatMemberNumber(m.owner.memberNumber) },
    }));
  }
}
