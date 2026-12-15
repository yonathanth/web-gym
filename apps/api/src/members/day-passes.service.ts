import { BadRequestException, Injectable } from "@nestjs/common";
import { addDays, businessToday, type DayPassSummary } from "@gym/shared";
import { AuditService } from "../audit/audit.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { randomCode } from "../security/crypto.service.js";
import { dbDate, isoDate } from "./status.js";

type DayPassRow = Prisma.DayPassGetPayload<object>;

export function dayPassStatus(p: DayPassRow, today = businessToday()): DayPassSummary["status"] {
  if (p.state === "void") return "void";
  if (today < isoDate(p.validFrom)) return "not_started";
  if (today > isoDate(p.validUntil)) return "expired";
  if (p.entriesUsed >= p.entriesAllowed) return "used";
  return "valid";
}

export function toDayPassSummary(p: DayPassRow, today = businessToday()): DayPassSummary {
  return {
    id: p.id,
    code: p.code,
    productName: p.productName,
    area: p.area,
    holderName: p.holderName,
    validFrom: isoDate(p.validFrom),
    validUntil: isoDate(p.validUntil),
    entriesAllowed: p.entriesAllowed,
    entriesUsed: p.entriesUsed,
    status: dayPassStatus(p, today),
    createdAt: p.createdAt.toISOString(),
  };
}

export function normalizePassCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

@Injectable()
export class DayPassesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async issue(
    tx: Prisma.TransactionClient,
    input: { productId: string; saleId: string | null; saleLineId?: string | null; holderName?: string | null; holderPhone?: string | null; validFrom?: string },
  ): Promise<DayPassRow> {
    const product = await tx.passProduct.findUnique({ where: { id: input.productId } });
    if (!product || product.archivedAt) throw new BadRequestException({ message: "That day pass isn't on sale.", code: "unknown_pass_product" });
    const validFrom = input.validFrom ?? businessToday();
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = `${randomCode(4)}-${randomCode(4)}`;
      try {
        const pass = await tx.dayPass.create({
          data: {
            code,
            productId: product.id,
            productName: product.name,
            area: product.area,
            holderName: input.holderName ?? null,
            holderPhone: input.holderPhone ?? null,
            validFrom: dbDate(validFrom),
            validUntil: dbDate(addDays(validFrom, product.validityDays - 1)),
            entriesAllowed: product.entries,
            saleId: input.saleId,
            saleLineId: input.saleLineId ?? null,
          },
        });
        await this.audit.record({ action: "day_pass.issue", entityType: "day_pass", entityId: pass.id, after: { code, product: product.name, saleId: input.saleId } }, tx);
        return pass;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
      }
    }
    throw new Error("Could not generate a unique pass code");
  }

  async voidForRefund(tx: Prisma.TransactionClient, saleLineId: string, count: number, refundId: string): Promise<string[]> {
    const passes = await tx.$queryRaw<{ id: string; code: string }[]>`
      SELECT id, code FROM day_passes
      WHERE sale_line_id = ${saleLineId}::uuid AND state = 'active' AND entries_used = 0
      ORDER BY created_at DESC LIMIT ${count} FOR UPDATE`;
    if (passes.length < count) {
      throw new BadRequestException({ message: "Some of these passes have already been used or cancelled, so they can't be refunded.", code: "pass_used" });
    }
    await tx.dayPass.updateMany({ where: { id: { in: passes.map((p) => p.id) } }, data: { state: "void" } });
    await this.audit.record({ action: "day_pass.void", entityType: "sale_line", entityId: saleLineId, meta: { refundId, codes: passes.map((p) => p.code) } }, tx);
    return passes.map((p) => p.code);
  }

  async list(date?: string): Promise<DayPassSummary[]> {
    const day = date ?? businessToday();
    const rows = await this.prisma.dayPass.findMany({
      where: { validFrom: { lte: dbDate(day) }, validUntil: { gte: dbDate(day) } },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return rows.map((p) => toDayPassSummary(p, businessToday()));
  }
}
