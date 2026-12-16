import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { AuditEntry, AuditPage, AuditVerifyResponse } from "@gym/shared";
import { AUDIT_EXPORT_MAX, auditExportQuerySchema, auditQuerySchema } from "@gym/shared";
import type { z } from "zod";
import { requestContext } from "../common/request-context.js";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

export type AuditInput = {
  action: string;
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  meta?: unknown;
  actorId?: string | null;
};

type Tx = Prisma.TransactionClient;

const GENESIS = "0".repeat(64);
const CHAIN_LOCK = 7_310_001;
const REDACTED_KEYS = new Set(["passwordHash", "mfaSecretEnc", "mfaPendingEnc", "accessHash", "refreshHash", "prevRefreshHash", "codeHash", "tokenHash", "password"]);

function canonical(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sanitize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(sanitize);
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([k]) => !REDACTED_KEYS.has(k))
        .map(([k, v]) => [k, sanitize(v)]),
    );
  }
  return value;
}

type ChainFields = {
  at: Date;
  actorId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  meta: unknown;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
};

export function chainHash(prevHash: string, fields: ChainFields): string {
  const body = canonical({ ...fields, at: fields.at.toISOString() });
  return createHash("sha256").update(`${prevHash}|${body}`).digest("hex");
}

const json = (v: unknown) => (v === undefined || v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditInput, tx?: Tx): Promise<void> {
    if (tx) return this.append(tx, input);
    await this.prisma.$transaction((t) => this.append(t, input));
  }

  private async append(tx: Tx, input: AuditInput) {
    const ctx = requestContext();
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHAIN_LOCK})`;
    const last = await tx.auditLog.findFirst({ orderBy: { id: "desc" }, select: { hash: true } });
    const prevHash = last?.hash ?? GENESIS;
    const fields: ChainFields = {
      at: new Date(),
      actorId: input.actorId === undefined ? (ctx.actorId ?? null) : input.actorId,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      before: sanitize(input.before) ?? null,
      after: sanitize(input.after) ?? null,
      meta: sanitize(input.meta) ?? null,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      requestId: ctx.requestId ?? null,
    };
    await tx.auditLog.create({
      data: {
        ...fields,
        before: json(fields.before),
        after: json(fields.after),
        meta: json(fields.meta),
        prevHash,
        hash: chainHash(prevHash, fields),
      },
    });
  }

  private where(query: Omit<z.output<typeof auditQuerySchema>, "limit">): Prisma.AuditLogWhereInput {
    return {
      ...(query.cursor ? { id: { lt: BigInt(query.cursor) } } : {}),
      ...(query.action ? { action: { startsWith: query.action } } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
      ...(query.from || query.to
        ? {
            at: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00+03:00`) } : {}),
              ...(query.to ? { lt: new Date(new Date(`${query.to}T00:00:00+03:00`).getTime() + 86_400_000) } : {}),
            },
          }
        : {}),
    };
  }

  async list(query: z.output<typeof auditQuerySchema>): Promise<AuditPage> {
    const rows = await this.prisma.auditLog.findMany({
      where: this.where(query),
      orderBy: { id: "desc" },
      take: query.limit + 1,
      include: { actor: { select: { id: true, fullName: true, email: true } } },
    });
    const page = rows.slice(0, query.limit);
    const entries: AuditEntry[] = page.map((r) => ({
      id: Number(r.id),
      at: r.at.toISOString(),
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      actor: r.actor,
      ip: r.ip,
      userAgent: r.userAgent,
      requestId: r.requestId,
      before: r.before,
      after: r.after,
      meta: r.meta,
    }));
    return { entries, nextCursor: rows.length > query.limit ? Number(page[page.length - 1]!.id) : null };
  }

  async exportRows(query: z.output<typeof auditExportQuerySchema>) {
    const rows = await this.prisma.auditLog.findMany({
      where: this.where(query),
      orderBy: { id: "asc" },
      take: AUDIT_EXPORT_MAX + 1,
      include: { actor: { select: { fullName: true, email: true } } },
    });
    return { rows: rows.slice(0, AUDIT_EXPORT_MAX), truncated: rows.length > AUDIT_EXPORT_MAX };
  }

  async verify(): Promise<AuditVerifyResponse> {
    let prevHash = GENESIS;
    let cursor = 0n;
    let checked = 0;
    for (;;) {
      const batch = await this.prisma.auditLog.findMany({ where: { id: { gt: cursor } }, orderBy: { id: "asc" }, take: 1000 });
      if (!batch.length) return { ok: true, checked, brokenAt: null };
      for (const row of batch) {
        const expected = chainHash(prevHash, {
          at: row.at,
          actorId: row.actorId,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          before: row.before,
          after: row.after,
          meta: row.meta,
          ip: row.ip,
          userAgent: row.userAgent,
          requestId: row.requestId,
        });
        if (row.prevHash !== prevHash || row.hash !== expected) return { ok: false, checked, brokenAt: Number(row.id) };
        prevHash = row.hash;
        cursor = row.id;
        checked++;
      }
    }
  }
}
