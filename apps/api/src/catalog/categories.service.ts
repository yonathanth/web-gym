import { Injectable, NotFoundException } from "@nestjs/common";
import type { categorySchema, CategorySummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { rethrowUnique } from "./mappers.js";

type Input = z.output<typeof categorySchema>;
const DUPLICATE = { name: "A category with this name already exists." };

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(includeArchived: boolean): Promise<CategorySummary[]> {
    const rows = await this.prisma.productCategory.findMany({
      where: includeArchived ? {} : { archivedAt: null },
      include: { _count: { select: { products: { where: { archivedAt: null } } } } },
      orderBy: { name: "asc" },
    });
    return rows.map((c) => ({ id: c.id, name: c.name, description: c.description, archived: c.archivedAt !== null, productCount: c._count.products }));
  }

  private async find(id: string) {
    const category = await this.prisma.productCategory.findUnique({ where: { id } });
    if (!category) throw new NotFoundException({ message: "Category not found.", code: "not_found" });
    return category;
  }

  async create(input: Input) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.productCategory.create({ data: input });
        await this.audit.record({ action: "category.create", entityType: "category", entityId: created.id, after: input }, tx);
        return created;
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async update(id: string, input: Input) {
    const before = await this.find(id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.productCategory.update({ where: { id }, data: input });
        await this.audit.record(
          { action: "category.update", entityType: "category", entityId: id, before: { name: before.name, description: before.description }, after: input },
          tx,
        );
        return updated;
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async setArchived(id: string, archived: boolean) {
    await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.productCategory.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await this.audit.record({ action: archived ? "category.archive" : "category.restore", entityType: "category", entityId: id }, tx);
      return updated;
    });
  }
}
