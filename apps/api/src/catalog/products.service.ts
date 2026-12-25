import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { productListQuerySchema, productSchema, productUpdateSchema, ProductSummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { productInclude, rethrowUnique, toProductSummary, type ProductRow } from "./mappers.js";

const DUPLICATE = { sku: "Another product already uses this SKU.", barcode: "Another product already uses this barcode." };

function snapshot(p: ProductRow) {
  return {
    name: p.name,
    sku: p.sku,
    barcode: p.barcode,
    category: p.category?.name ?? null,
    unit: p.unit,
    sellPrice: p.sellPrice,
    taxRateBp: p.taxRateBp,
    exciseRateBp: p.exciseRateBp,
    hsCode: p.hsCode,
    priceIncludesTax: p.priceIncludesTax,
    trackStock: p.trackStock,
    reorderLevel: p.reorderLevel,
  };
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async list(query: z.output<typeof productListQuerySchema>): Promise<ProductSummary[]> {
    const where: Prisma.ProductWhereInput = {
      archivedAt: query.status === "archived" ? { not: null } : null,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: "insensitive" } },
              { sku: { contains: query.search, mode: "insensitive" } },
              { barcode: { startsWith: query.search } },
            ],
          }
        : {}),
      ...(query.stock === "out" ? { trackStock: true, onHand: 0 } : {}),
    };
    const rows = await this.prisma.product.findMany({ where, include: productInclude, orderBy: { name: "asc" } });
    const products = rows.map(toProductSummary);
    return query.stock === "low" ? products.filter((p) => p.stockStatus === "low" || p.stockStatus === "out") : products;
  }

  private async find(id: string): Promise<ProductRow> {
    const product = await this.prisma.product.findUnique({ where: { id }, include: productInclude });
    if (!product) throw new NotFoundException({ message: "Product not found.", code: "not_found" });
    return product;
  }

  async get(id: string): Promise<ProductSummary> {
    return toProductSummary(await this.find(id));
  }

  private async assertCategory(categoryId: string | null | undefined) {
    if (!categoryId) return;
    const category = await this.prisma.productCategory.findUnique({ where: { id: categoryId } });
    if (!category || category.archivedAt) throw new BadRequestException({ message: "Pick an active category.", code: "unknown_category" });
  }

  async create(input: z.output<typeof productSchema>): Promise<ProductSummary> {
    await this.assertCategory(input.categoryId);
    const taxRateBp = input.taxRateBp ?? (await this.settings.defaultVatBp());
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { sku, ...data } = input;
        let product = await tx.product.create({ data: { ...data, taxRateBp, sku: sku ?? `TMP-${randomUUID()}` }, include: productInclude });
        if (!sku) {
          product = await tx.product.update({ where: { id: product.id }, data: { sku: `P-${String(product.code).padStart(5, "0")}` }, include: productInclude });
        }
        await this.audit.record({ action: "product.create", entityType: "product", entityId: product.id, after: snapshot(product) }, tx);
        return toProductSummary(product);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async update(id: string, input: z.output<typeof productUpdateSchema>): Promise<ProductSummary> {
    const before = await this.find(id);
    await this.assertCategory(input.categoryId);
    if (input.trackStock === false && before.trackStock && before.onHand > 0) {
      throw new BadRequestException({ message: `Write off or count the ${before.onHand} ${before.unit} in stock before turning off stock tracking.`, code: "has_stock" });
    }
    const { sku, ...rest } = input;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const product = await tx.product.update({ where: { id }, data: { ...rest, ...(sku ? { sku } : {}) }, include: productInclude });
        const priceChanged = before.sellPrice !== product.sellPrice;
        await this.audit.record(
          { action: priceChanged ? "product.price_change" : "product.update", entityType: "product", entityId: id, before: snapshot(before), after: snapshot(product) },
          tx,
        );
        return toProductSummary(product);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async setArchived(id: string, archived: boolean): Promise<ProductSummary> {
    await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.update({ where: { id }, data: { archivedAt: archived ? new Date() : null }, include: productInclude });
      await this.audit.record({ action: archived ? "product.archive" : "product.restore", entityType: "product", entityId: id }, tx);
      return toProductSummary(product);
    });
  }
}
