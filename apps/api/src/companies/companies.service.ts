import { Injectable, NotFoundException } from "@nestjs/common";
import type { companySchema, CompanySummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { rethrowUnique } from "../catalog/mappers.js";
import type { Company } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

type Input = z.output<typeof companySchema>;
const DUPLICATE = { tin: "A company with this TIN already exists." };

const toSummary = (c: Company): CompanySummary => ({
  id: c.id,
  name: c.name,
  tin: c.tin,
  vatNumber: c.vatNumber,
  phone: c.phone,
  email: c.email,
  region: c.region,
  city: c.city,
  address: c.address,
  archived: c.archivedAt !== null,
});

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(archived: boolean, search?: string): Promise<CompanySummary[]> {
    const rows = await this.prisma.company.findMany({
      where: {
        archivedAt: archived ? { not: null } : null,
        ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { tin: { startsWith: search } }, { phone: { contains: search } }] } : {}),
      },
      orderBy: { name: "asc" },
      take: 200,
    });
    return rows.map(toSummary);
  }

  private async find(id: string) {
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) throw new NotFoundException({ message: "Company not found.", code: "not_found" });
    return company;
  }

  async create(input: Input): Promise<CompanySummary> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const company = await tx.company.create({ data: input });
        await this.audit.record({ action: "company.create", entityType: "company", entityId: company.id, after: input }, tx);
        return toSummary(company);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async update(id: string, input: Input): Promise<CompanySummary> {
    const before = toSummary(await this.find(id));
    try {
      return await this.prisma.$transaction(async (tx) => {
        const company = await tx.company.update({ where: { id }, data: input });
        await this.audit.record({ action: "company.update", entityType: "company", entityId: id, before, after: input }, tx);
        return toSummary(company);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async setArchived(id: string, archived: boolean): Promise<CompanySummary> {
    await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await this.audit.record({ action: archived ? "company.archive" : "company.restore", entityType: "company", entityId: id }, tx);
      return toSummary(company);
    });
  }
}
