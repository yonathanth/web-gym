import { Injectable } from "@nestjs/common";
import {
  AREAS,
  businessToday,
  daysBetween,
  formatMemberNumber,
  formatMembershipNumber,
  MEMBER_CARD_PREFIX,
  PASS_CODE_PATTERN,
  type Area,
  type CheckInEntry,
  type checkInListQuerySchema,
  type CheckInResult,
  type checkInSchema,
  type CheckInStats,
} from "@gym/shared";
import type { z } from "zod";
import { requestContext } from "../common/request-context.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { dayPassStatus, normalizePassCode } from "./day-passes.service.js";
import { membershipInclude, type MembershipRow } from "./memberships.service.js";
import { activeFreeze, dbDate, isoDate, membershipStatus } from "./status.js";

type Outcome = {
  allowed: boolean;
  message: string;
  reason: string | null;
  warning: string | null;
  method: "search" | "card" | "pass";
  memberId: string | null;
  membershipId: string | null;
  dayPassId: string | null;
};

const longDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const clock = (d: Date) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Addis_Ababa" }).format(d);

@Injectable()
export class CheckInService {
  constructor(private readonly prisma: PrismaService) {}

  private judgeMemberships(memberships: MembershipRow[], area: Area, today: string): Omit<Outcome, "method" | "memberId" | "warning"> & { membership: MembershipRow | null } {
    const withStatus = memberships.map((m) => ({ m, status: membershipStatus(m, today) }));
    const usable = withStatus
      .filter((x) => x.status === "active" && x.m.access.includes(area))
      .sort((a, b) => b.m.endDate.getTime() - a.m.endDate.getTime())[0];
    if (usable) return { allowed: true, message: "Welcome", reason: null, membershipId: usable.m.id, dayPassId: null, membership: usable.m };

    const pick = (s: string) => withStatus.filter((x) => x.status === s).sort((a, b) => b.m.endDate.getTime() - a.m.endDate.getTime())[0]?.m;
    const deny = (reason: string, message: string, m?: MembershipRow) => ({ allowed: false, message, reason, membershipId: m?.id ?? null, dayPassId: null, membership: m ?? null });

    const activeElsewhere = pick("active");
    if (activeElsewhere) return deny("no_area_access", `Membership doesn't include the ${AREAS[area].toLowerCase()}`, activeElsewhere);
    const frozen = pick("frozen");
    if (frozen) return deny("frozen", `Membership is frozen until ${longDate(isoDate(activeFreeze(frozen, today)!.endDate))}`, frozen);
    const scheduled = pick("scheduled");
    if (scheduled) return deny("not_started", `Membership starts on ${longDate(isoDate(scheduled.startDate))}`, scheduled);
    const pending = pick("pending_payment");
    if (pending) return deny("pending_payment", "Membership is waiting for payment", pending);
    const expired = pick("expired");
    if (expired) return deny("expired", `Membership expired on ${longDate(isoDate(expired.endDate))}`, expired);
    const cancelled = pick("cancelled");
    if (cancelled) return deny("cancelled", "Membership was cancelled", cancelled);
    return deny("no_membership", "No membership");
  }

  async checkIn(input: z.output<typeof checkInSchema>): Promise<CheckInResult> {
    const today = businessToday();
    const scan = input.scan?.trim();
    let memberId = input.memberId ?? null;
    let method: Outcome["method"] = "search";

    if (scan?.startsWith(MEMBER_CARD_PREFIX)) {
      method = "card";
      const member = await this.prisma.member.findUnique({ where: { cardToken: scan.slice(MEMBER_CARD_PREFIX.length) }, select: { id: true } });
      if (!member) return this.record(input.area, today, { allowed: false, message: "Card not recognised. It may have been replaced.", reason: "unknown_card", warning: null, method, memberId: null, membershipId: null, dayPassId: null }, input.note);
      memberId = member.id;
    } else if (scan && PASS_CODE_PATTERN.test(scan.toUpperCase())) {
      return this.checkInPass(input.area, today, normalizePassCode(scan), input.note);
    } else if (scan) {
      const number = scan.match(/^(?:m-?)?0*(\d{1,9})$/i);
      const member = number ? await this.prisma.member.findUnique({ where: { memberNumber: Number(number[1]) }, select: { id: true } }) : null;
      if (!member) return this.record(input.area, today, { allowed: false, message: "No member or pass matches that code", reason: "unknown_code", warning: null, method, memberId: null, membershipId: null, dayPassId: null }, input.note);
      memberId = member.id;
    }

    const member = await this.prisma.member.findUnique({
      where: { id: memberId! },
      include: { seats: { where: { removedAt: null }, include: { membership: { include: membershipInclude } } } },
    });
    if (!member) return this.record(input.area, today, { allowed: false, message: "Member not found", reason: "unknown_member", warning: null, method, memberId: null, membershipId: null, dayPassId: null }, input.note);
    if (member.archivedAt) return this.record(input.area, today, { allowed: false, message: "This member is archived", reason: "archived_member", warning: null, method, memberId: member.id, membershipId: null, dayPassId: null }, input.note);

    const verdict = this.judgeMemberships(member.seats.map((s) => s.membership), input.area, today);
    let warning: string | null = null;
    if (verdict.allowed && verdict.membership) {
      const previous = await this.prisma.checkIn.findFirst({
        where: { memberId: member.id, area: input.area, allowed: true, businessDate: dbDate(today) },
        orderBy: { at: "desc" },
      });
      const left = daysBetween(today, isoDate(verdict.membership.endDate)) + 1;
      if (previous) warning = `Already checked in today at ${clock(previous.at)}`;
      else if (left <= 3) warning = left === 1 ? "Membership ends today" : `Membership ends in ${left} days`;
    }
    return this.record(input.area, today, { ...verdict, warning, method, memberId: member.id }, input.note);
  }

  private async checkInPass(area: Area, today: string, code: string, note?: string | null): Promise<CheckInResult> {
    const pass = await this.prisma.dayPass.findUnique({ where: { code } });
    const base = { warning: null, method: "pass" as const, memberId: null, membershipId: null };
    if (!pass) return this.record(area, today, { ...base, allowed: false, message: "Pass code not recognised", reason: "unknown_pass", dayPassId: null }, note);
    const status = dayPassStatus(pass, today);
    const deny = (reason: string, message: string) => this.record(area, today, { ...base, allowed: false, message, reason, dayPassId: pass.id }, note);
    if (status === "void") return deny("pass_void", "This pass was cancelled");
    if (status === "not_started") return deny("pass_not_started", `Pass is valid from ${longDate(isoDate(pass.validFrom))}`);
    if (status === "expired") return deny("pass_expired", `Pass expired on ${longDate(isoDate(pass.validUntil))}`);
    if (pass.area !== area) return deny("pass_wrong_area", `This pass is for the ${AREAS[pass.area].toLowerCase()}`);
    if (status === "used") return deny("pass_used", "This pass has already been used");

    const claimed = await this.prisma.dayPass.updateMany({ where: { id: pass.id, state: "active", entriesUsed: { lt: pass.entriesAllowed } }, data: { entriesUsed: { increment: 1 } } });
    if (claimed.count === 0) return deny("pass_used", "This pass has already been used");
    return this.record(area, today, { ...base, allowed: true, message: "Welcome", reason: null, dayPassId: pass.id }, note);
  }

  private async record(area: Area, today: string, o: Outcome, note?: string | null): Promise<CheckInResult> {
    const row = await this.prisma.checkIn.create({
      data: {
        businessDate: dbDate(today),
        area,
        allowed: o.allowed,
        reason: o.reason,
        method: o.method,
        memberId: o.memberId,
        membershipId: o.membershipId,
        dayPassId: o.dayPassId,
        note: note ?? null,
        actorId: requestContext().actorId ?? null,
      },
      include: {
        member: { select: { id: true, fullName: true, memberNumber: true } },
        membership: { select: { id: true, number: true, planName: true, endDate: true } },
        dayPass: { select: { id: true, code: true, productName: true, entriesAllowed: true, entriesUsed: true } },
      },
    });
    return {
      id: row.id,
      allowed: row.allowed,
      area,
      message: o.message,
      warning: o.warning,
      member: row.member ? { id: row.member.id, fullName: row.member.fullName, memberNumber: formatMemberNumber(row.member.memberNumber) } : null,
      membership: row.membership
        ? {
            id: row.membership.id,
            number: formatMembershipNumber(row.membership.number),
            planName: row.membership.planName,
            endDate: isoDate(row.membership.endDate),
            daysLeft: daysBetween(today, isoDate(row.membership.endDate)) + 1,
          }
        : null,
      pass: row.dayPass ? { id: row.dayPass.id, code: row.dayPass.code, productName: row.dayPass.productName, entriesLeft: row.dayPass.entriesAllowed - row.dayPass.entriesUsed } : null,
      at: row.at.toISOString(),
    };
  }

  async list(query: z.output<typeof checkInListQuerySchema>): Promise<CheckInEntry[]> {
    const rows = await this.prisma.checkIn.findMany({
      where: {
        ...(query.memberId ? {} : { businessDate: dbDate(query.date ?? businessToday()) }),
        ...(query.area ? { area: query.area } : {}),
        ...(query.result ? { allowed: query.result === "allowed" } : {}),
        ...(query.memberId ? { memberId: query.memberId } : {}),
      },
      include: {
        member: { select: { id: true, fullName: true, memberNumber: true } },
        dayPass: { select: { id: true, code: true } },
        actor: { select: { id: true, fullName: true } },
      },
      orderBy: { at: "desc" },
      take: query.limit,
    });
    return rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      area: r.area,
      allowed: r.allowed,
      reason: r.reason,
      method: r.method,
      member: r.member ? { id: r.member.id, fullName: r.member.fullName, memberNumber: formatMemberNumber(r.member.memberNumber) } : null,
      pass: r.dayPass,
      actor: r.actor,
    }));
  }

  async stats(date = businessToday()): Promise<CheckInStats> {
    const rows = await this.prisma.checkIn.findMany({ where: { businessDate: dbDate(date) }, select: { at: true, area: true, allowed: true, memberId: true } });
    const allowed = rows.filter((r) => r.allowed);
    const hourOf = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Africa/Addis_Ababa" }).format(d));
    const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: allowed.filter((r) => hourOf(r.at) === hour).length }));
    return {
      date,
      total: allowed.length,
      gym: allowed.filter((r) => r.area === "gym").length,
      spa: allowed.filter((r) => r.area === "spa").length,
      denied: rows.length - allowed.length,
      uniqueMembers: new Set(allowed.map((r) => r.memberId).filter(Boolean)).size,
      byHour,
    };
  }
}
