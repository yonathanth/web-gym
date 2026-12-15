import { Injectable, NotFoundException } from "@nestjs/common";
import type { supplierSchema, SupplierSummary } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { rethrowUnique } from "./mappers.js";

type Input = z.output<typeof supplierSchema>;
const DUPLICATE = { name: "A supplier with this name already exists." };

const include = {
  _count: { select: { receipts: true } },
  receipts: { orderBy: { receivedAt: "desc" }, take: 1, select: { receivedAt: true } },
} satisfies Prisma.SupplierInclude;

type Row = Prisma.SupplierGetPayload<{ include: typeof include }>;

function toSummary(s: Row): SupplierSummary {
  return {
    id: s.id,
    name: s.name,
    contactName: s.contactName,
    phone: s.phone,
    email: s.email,
    tin: s.tin,
    address: s.address,
    notes: s.notes,
    archived: s.archivedAt !== null,
    receiptCount: s._count.receipts,
    lastReceiptAt: s.receipts[0]?.receivedAt.toISOString() ?? null,
  };
}

function snapshot(s: Input | Row) {
  return { name: s.name, contactName: s.contactName ?? null, phone: s.phone ?? null, email: s.email ?? null, tin: s.tin ?? null, address: s.address ?? null };
}

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(includeArchived: boolean, search?: string): Promise<SupplierSummary[]> {
    const rows = await this.prisma.supplier.findMany({
      where: {
        ...(includeArchived ? {} : { archivedAt: null }),
        ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { phone: { contains: search } }, { tin: { contains: search } }] } : {}),
      },
      include,
      orderBy: { name: "asc" },
    });
    return rows.map(toSummary);
  }

  private async find(id: string) {
    const supplier = await this.prisma.supplier.findUnique({ where: { id }, include });
    if (!supplier) throw new NotFoundException({ message: "Supplier not found.", code: "not_found" });
    return supplier;
  }

  async create(input: Input): Promise<SupplierSummary> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.supplier.create({ data: input, include });
        await this.audit.record({ action: "supplier.create", entityType: "supplier", entityId: created.id, after: snapshot(input) }, tx);
        return toSummary(created);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async update(id: string, input: Input): Promise<SupplierSummary> {
    const before = await this.find(id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.supplier.update({ where: { id }, data: input, include });
        await this.audit.record({ action: "supplier.update", entityType: "supplier", entityId: id, before: snapshot(before), after: snapshot(input) }, tx);
        return toSummary(updated);
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async setArchived(id: string, archived: boolean): Promise<SupplierSummary> {
    await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.supplier.update({ where: { id }, data: { archivedAt: archived ? new Date() : null }, include });
      await this.audit.record({ action: archived ? "supplier.archive" : "supplier.restore", entityType: "supplier", entityId: id }, tx);
      return toSummary(updated);
    });
  }
}
