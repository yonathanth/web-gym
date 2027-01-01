import { Injectable, NotFoundException } from "@nestjs/common";
import {
  businessToday,
  formatMemberNumber,
  MEMBER_CARD_PREFIX,
  type MemberDetail,
  type memberListQuerySchema,
  type memberSchema,
  type MemberStanding,
  type MemberStats,
  type MemberSummary,
} from "@gym/shared";
import QRCode from "qrcode";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { requestContext } from "../common/request-context.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { randomToken } from "../security/crypto.service.js";
import { membershipInclude, MembershipsService, toMembershipSummary } from "./memberships.service.js";
import { dbDate, isoDate, membershipStatus, type MembershipLike } from "./status.js";

type Input = z.output<typeof memberSchema>;

const LIST_LIMIT = 500;

const memberInclude = {
  seats: { where: { removedAt: null }, include: { membership: { include: membershipInclude } } },
  pastInvoices: { orderBy: { date: "desc" } },
  checkIns: { where: { allowed: true }, orderBy: { at: "desc" }, take: 1, select: { at: true } },
} satisfies Prisma.MemberInclude;

type MemberRow = Prisma.MemberGetPayload<{ include: typeof memberInclude }>;

function snapshot(m: Input | MemberRow) {
  return {
    fullName: m.fullName,
    phone: m.phone ?? null,
    gender: m.gender ?? null,
    dateOfBirth: m.dateOfBirth instanceof Date ? isoDate(m.dateOfBirth) : (m.dateOfBirth ?? null),
    emergencyName: m.emergencyName ?? null,
    emergencyPhone: m.emergencyPhone ?? null,
  };
}

const STANDINGS: MemberStanding[] = ["active", "frozen", "scheduled", "pending_payment", "expired", "none"];

function standing(memberships: MembershipLike[], today: string): MemberStanding {
  const held = new Set<string>(memberships.map((m) => membershipStatus(m, today)));
  return STANDINGS.find((s) => held.has(s)) ?? "none";
}

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly memberships: MembershipsService,
    private readonly audit: AuditService,
  ) {}

  private summarize(m: MemberRow, today: string): MemberSummary {
    const best = this.memberships.bestFor(m.seats.map((s) => s.membership), today);
    const bestStatus = best ? toMembershipSummary(best, today).status : null;
    const current = bestStatus === "active" || bestStatus === "frozen";
    return {
      id: m.id,
      memberNumber: formatMemberNumber(m.memberNumber),
      fullName: m.fullName,
      phone: m.phone,
      status: m.archivedAt ? "archived" : current ? "active" : "inactive",
      membership: standing(m.seats.map((s) => s.membership), today),
      currentPlan: best && bestStatus !== "cancelled" ? best.planName : null,
      validUntil: best && bestStatus !== "cancelled" && bestStatus !== "pending_payment" ? isoDate(best.endDate) : null,
      lastCheckInAt: m.checkIns[0]?.at.toISOString() ?? null,
      createdAt: m.createdAt.toISOString(),
    };
  }

  private async find(id: string): Promise<MemberRow> {
    const m = await this.prisma.member.findUnique({ where: { id }, include: memberInclude });
    if (!m) throw new NotFoundException({ message: "Member not found.", code: "not_found" });
    return m;
  }

  async list(query: z.output<typeof memberListQuerySchema>): Promise<MemberSummary[]> {
    const search = query.search;
    const numberMatch = search?.match(/^(?:m-?)?0*(\d{1,9})$/i);
    const filtered = query.membership !== undefined || (query.status !== undefined && query.status !== "archived");
    const rows = await this.prisma.member.findMany({
      where: {
        ...(query.status === "archived" ? { archivedAt: { not: null } } : { archivedAt: null }),
        ...(search
          ? {
              OR: [
                { fullName: { contains: search, mode: "insensitive" } },
                { phone: { contains: search.replace(/\s/g, "") } },
                ...(numberMatch ? [{ memberNumber: Number(numberMatch[1]) }] : []),
              ],
            }
          : {}),
      },
      include: memberInclude,
      orderBy: { fullName: "asc" },
      ...(filtered ? {} : { take: LIST_LIMIT }),
    });
    const today = businessToday();
    const list = rows.map((m) => this.summarize(m, today));
    return filtered ? list.filter((m) => (!query.membership || m.membership === query.membership) && (!query.status || m.status === query.status)).slice(0, LIST_LIMIT) : list;
  }

  async stats(): Promise<MemberStats> {
    const today = businessToday();
    const [rows, archived] = await Promise.all([
      this.prisma.member.findMany({
        where: { archivedAt: null },
        select: { seats: { where: { removedAt: null }, select: { membership: { select: { state: true, startDate: true, endDate: true, freezes: { select: { startDate: true, endDate: true, endedEarlyAt: true } } } } } } },
      }),
      this.prisma.member.count({ where: { archivedAt: { not: null } } }),
    ]);
    const stats: MemberStats = { total: rows.length, archived, active: 0, frozen: 0, scheduled: 0, pending_payment: 0, expired: 0, none: 0 };
    for (const m of rows) stats[standing(m.seats.map((s) => s.membership), today)]++;
    return stats;
  }

  async get(id: string): Promise<MemberDetail> {
    const m = await this.find(id);
    const today = businessToday();
    return {
      ...this.summarize(m, today),
      gender: m.gender,
      dateOfBirth: m.dateOfBirth ? isoDate(m.dateOfBirth) : null,
      emergencyName: m.emergencyName,
      emergencyPhone: m.emergencyPhone,
      notes: m.notes,
      memberships: m.seats
        .map((s) => toMembershipSummary(s.membership, today))
        .sort((a, b) => (a.endDate < b.endDate ? 1 : -1)),
      pastInvoices: m.pastInvoices.map((i) => ({ id: i.id, number: i.number, date: isoDate(i.date), service: i.service, amount: i.amount })),
    };
  }

  async create(input: Input): Promise<MemberDetail> {
    const id = await this.prisma.$transaction(async (tx) => {
      const m = await tx.member.create({
        data: { ...input, dateOfBirth: input.dateOfBirth ? dbDate(input.dateOfBirth) : null, cardToken: randomToken(18), createdById: requestContext().actorId ?? null },
      });
      await this.audit.record({ action: "member.create", entityType: "member", entityId: m.id, after: snapshot(input) }, tx);
      return m.id;
    });
    return this.get(id);
  }

  async update(id: string, input: Input): Promise<MemberDetail> {
    const before = await this.find(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.member.update({ where: { id }, data: { ...input, dateOfBirth: input.dateOfBirth ? dbDate(input.dateOfBirth) : null } });
      await this.audit.record({ action: "member.update", entityType: "member", entityId: id, before: snapshot(before), after: snapshot(input) }, tx);
    });
    return this.get(id);
  }

  async setArchived(id: string, archived: boolean): Promise<MemberDetail> {
    await this.find(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.member.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await this.audit.record({ action: archived ? "member.archive" : "member.restore", entityType: "member", entityId: id }, tx);
    });
    return this.get(id);
  }

  async card(id: string): Promise<{ memberNumber: string; fullName: string; qrDataUrl: string }> {
    const m = await this.prisma.member.findUnique({ where: { id } });
    if (!m) throw new NotFoundException({ message: "Member not found.", code: "not_found" });
    const qrDataUrl = await QRCode.toDataURL(`${MEMBER_CARD_PREFIX}${m.cardToken}`, { errorCorrectionLevel: "M", margin: 1, width: 320 });
    return { memberNumber: formatMemberNumber(m.memberNumber), fullName: m.fullName, qrDataUrl };
  }

  async reissueCard(id: string) {
    await this.find(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.member.update({ where: { id }, data: { cardToken: randomToken(18) } });
      await this.audit.record({ action: "member.card_reissued", entityType: "member", entityId: id }, tx);
    });
    return this.card(id);
  }
}
