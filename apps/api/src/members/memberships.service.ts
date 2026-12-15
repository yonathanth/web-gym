import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  addDays,
  businessToday,
  daysBetween,
  formatMemberNumber,
  formatMembershipNumber,
  periodEnd,
  type createMembershipSchema,
  type freezeSchema,
  type membershipListQuerySchema,
  type MembershipSummary,
} from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { requestContext } from "../common/request-context.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { activeFreeze, daysLeft, dbDate, freezeDays, isoDate, membershipStatus } from "./status.js";

const memberRef = { select: { id: true, fullName: true, memberNumber: true } } as const;

export const membershipInclude = {
  owner: memberRef,
  seats: { where: { removedAt: null }, include: { member: memberRef }, orderBy: { addedAt: "asc" } },
  freezes: { orderBy: { startDate: "asc" } },
} satisfies Prisma.MembershipInclude;

export type MembershipRow = Prisma.MembershipGetPayload<{ include: typeof membershipInclude }>;

const ref = (m: { id: string; fullName: string; memberNumber: number }) => ({ id: m.id, fullName: m.fullName, memberNumber: formatMemberNumber(m.memberNumber) });

export function toMembershipSummary(m: MembershipRow, today = businessToday()): MembershipSummary {
  return {
    id: m.id,
    number: formatMembershipNumber(m.number),
    planId: m.planId,
    planName: m.planName,
    kind: m.kind,
    maxMembers: m.maxMembers,
    access: m.access,
    price: m.price,
    status: membershipStatus(m, today),
    startDate: isoDate(m.startDate),
    endDate: isoDate(m.endDate),
    daysLeft: daysLeft(m, today),
    owner: ref(m.owner),
    members: m.seats.map((s) => ref(s.member)),
    freezes: m.freezes.map((f) => ({
      id: f.id,
      startDate: isoDate(f.startDate),
      endDate: isoDate(f.endDate),
      days: freezeDays(f),
      reason: f.reason,
      ended: f.endedEarlyAt !== null || isoDate(f.endDate) < today,
    })),
    freezeDaysUsed: m.freezes.reduce((sum, f) => sum + freezeDays(f), 0),
    maxFreezeDays: m.maxFreezeDays,
    cancelReason: m.cancelReason,
    createdAt: m.createdAt.toISOString(),
  };
}

function snapshot(m: MembershipSummary) {
  return { status: m.status, startDate: m.startDate, endDate: m.endDate, members: m.members.map((x) => x.memberNumber) };
}

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async find(id: string, tx: Prisma.TransactionClient = this.prisma): Promise<MembershipRow> {
    const m = await tx.membership.findUnique({ where: { id }, include: membershipInclude });
    if (!m) throw new NotFoundException({ message: "Membership not found.", code: "not_found" });
    return m;
  }

  async get(id: string): Promise<MembershipSummary> {
    return toMembershipSummary(await this.find(id));
  }

  async list(query: z.output<typeof membershipListQuerySchema>): Promise<MembershipSummary[]> {
    const today = businessToday();
    const where: Prisma.MembershipWhereInput = { ...(query.planId ? { planId: query.planId } : {}) };
    if (query.expiringWithinDays !== undefined) {
      Object.assign(where, { state: "active", endDate: { gte: dbDate(today), lte: dbDate(addDays(today, query.expiringWithinDays)) } });
    } else if (query.status === "pending_payment" || query.status === "cancelled") {
      where.state = query.status;
    } else if (query.status === "expired") {
      Object.assign(where, { state: "active", endDate: { lt: dbDate(today) } });
    } else if (query.status) {
      Object.assign(where, { state: "active", endDate: { gte: dbDate(today) } });
    }
    const rows = await this.prisma.membership.findMany({ where, include: membershipInclude, orderBy: { number: "desc" }, take: 500 });
    const list = rows.map((m) => toMembershipSummary(m, today));
    return query.status && query.expiringWithinDays === undefined ? list.filter((m) => m.status === query.status) : list;
  }

  async create(input: z.output<typeof createMembershipSchema>): Promise<MembershipSummary> {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: input.planId } });
    if (!plan || plan.archivedAt) throw new BadRequestException({ message: "Pick an active plan.", code: "unknown_plan" });
    if (input.startDate < businessToday()) throw new BadRequestException({ message: "The start date can't be in the past.", code: "past_start" });

    const memberIds = [input.ownerId, ...input.memberIds.filter((id) => id !== input.ownerId)];
    if (memberIds.length > plan.maxMembers) {
      throw new BadRequestException({ message: `${plan.name} covers ${plan.maxMembers} ${plan.maxMembers === 1 ? "person" : "people"}.`, code: "too_many_members" });
    }
    const members = await this.prisma.member.findMany({ where: { id: { in: memberIds } } });
    if (members.length !== memberIds.length || members.some((m) => m.archivedAt)) {
      throw new BadRequestException({ message: "One of the selected members doesn't exist or is archived.", code: "unknown_member" });
    }

    const endDate = periodEnd(input.startDate, plan.durationValue, plan.durationUnit);
    const id = await this.prisma.$transaction(async (tx) => {
      const m = await tx.membership.create({
        data: {
          planId: plan.id,
          ownerId: input.ownerId,
          planName: plan.name,
          kind: plan.kind,
          maxMembers: plan.maxMembers,
          access: plan.access,
          price: plan.price,
          maxFreezeDays: plan.maxFreezeDays,
          startDate: dbDate(input.startDate),
          endDate: dbDate(endDate),
          createdById: requestContext().actorId ?? null,
          seats: { create: memberIds.map((memberId) => ({ memberId })) },
        },
      });
      await this.audit.record(
        { action: "membership.create", entityType: "membership", entityId: m.id, after: { plan: plan.name, price: plan.price, startDate: input.startDate, endDate, memberIds } },
        tx,
      );
      return m.id;
    });
    return this.get(id);
  }

  async activate(tx: Prisma.TransactionClient, id: string, saleId: string): Promise<MembershipRow> {
    await tx.$queryRaw`SELECT id FROM memberships WHERE id = ${id}::uuid FOR UPDATE`;
    const m = await this.find(id, tx);
    if (m.state !== "pending_payment") throw new BadRequestException({ message: `${formatMembershipNumber(m.number)} isn't waiting for payment.`, code: "not_pending" });
    const today = businessToday();
    const shift = Math.max(0, daysBetween(isoDate(m.startDate), today));
    const updated = await tx.membership.update({
      where: { id },
      data: {
        state: "active",
        saleId,
        activatedAt: new Date(),
        startDate: dbDate(addDays(isoDate(m.startDate), shift)),
        endDate: dbDate(addDays(isoDate(m.endDate), shift)),
      },
      include: membershipInclude,
    });
    await this.audit.record({ action: "membership.activate", entityType: "membership", entityId: id, meta: { saleId, shiftedDays: shift } }, tx);
    return updated;
  }

  async cancelForRefund(tx: Prisma.TransactionClient, id: string, refundId: string, reason: string) {
    const m = await tx.membership.findUniqueOrThrow({ where: { id } });
    if (m.state === "cancelled") return;
    await tx.membership.update({ where: { id }, data: { state: "cancelled", cancelledAt: new Date(), cancelReason: `Refunded: ${reason}` } });
    await this.audit.record({ action: "membership.cancel", entityType: "membership", entityId: id, meta: { reason, refundId, wasPaid: m.state === "active" } }, tx);
  }

  private assertChangeable(m: MembershipRow) {
    const status = membershipStatus(m);
    if (status === "cancelled" || status === "expired") {
      throw new BadRequestException({ message: `This membership is ${status}.`, code: `membership_${status}` });
    }
    return status;
  }

  async addMember(id: string, memberId: string): Promise<MembershipSummary> {
    const m = await this.find(id);
    this.assertChangeable(m);
    if (m.seats.some((s) => s.memberId === memberId)) throw new BadRequestException({ message: "Already on this membership.", code: "duplicate_member" });
    if (m.seats.length >= m.maxMembers) throw new BadRequestException({ message: `All ${m.maxMembers} places are taken.`, code: "membership_full" });
    const member = await this.prisma.member.findUnique({ where: { id: memberId } });
    if (!member || member.archivedAt) throw new BadRequestException({ message: "Pick an active member.", code: "unknown_member" });

    await this.prisma.$transaction(async (tx) => {
      await tx.membershipMember.create({ data: { membershipId: id, memberId } });
      await this.audit.record({ action: "membership.member_added", entityType: "membership", entityId: id, meta: { memberId, member: formatMemberNumber(member.memberNumber) } }, tx);
    });
    return this.get(id);
  }

  async removeMember(id: string, memberId: string): Promise<MembershipSummary> {
    const m = await this.find(id);
    this.assertChangeable(m);
    if (memberId === m.ownerId) throw new BadRequestException({ message: "The owner can't be removed from their own membership.", code: "owner_seat" });
    const seat = m.seats.find((s) => s.memberId === memberId);
    if (!seat) throw new NotFoundException({ message: "That person isn't on this membership.", code: "not_found" });
    await this.prisma.$transaction(async (tx) => {
      await tx.membershipMember.update({ where: { id: seat.id }, data: { removedAt: new Date() } });
      await this.audit.record({ action: "membership.member_removed", entityType: "membership", entityId: id, meta: { memberId } }, tx);
    });
    return this.get(id);
  }

  async freeze(id: string, input: z.output<typeof freezeSchema>): Promise<MembershipSummary> {
    const m = await this.find(id);
    const status = this.assertChangeable(m);
    if (status === "pending_payment") throw new BadRequestException({ message: "Only paid memberships can be frozen.", code: "not_paid" });
    const today = businessToday();
    if (input.startDate < today) throw new BadRequestException({ message: "A freeze can't start in the past.", code: "past_start" });
    if (input.startDate < isoDate(m.startDate) || input.startDate > isoDate(m.endDate)) {
      throw new BadRequestException({ message: "The freeze must start while the membership is running.", code: "outside_membership" });
    }
    const used = m.freezes.reduce((sum, f) => sum + freezeDays(f), 0);
    if (used + input.days > m.maxFreezeDays) {
      throw new BadRequestException({
        message: m.maxFreezeDays === 0 ? "This plan doesn't allow freezing." : `Only ${m.maxFreezeDays - used} freeze day${m.maxFreezeDays - used === 1 ? "" : "s"} left on this plan.`,
        code: "freeze_limit",
      });
    }
    const end = addDays(input.startDate, input.days - 1);
    const overlaps = m.freezes.some((f) => freezeDays(f) > 0 && isoDate(f.startDate) <= end && input.startDate <= isoDate(f.endDate));
    if (overlaps) throw new BadRequestException({ message: "This overlaps another freeze.", code: "freeze_overlap" });

    await this.prisma.$transaction(async (tx) => {
      await tx.membershipFreeze.create({
        data: { membershipId: id, startDate: dbDate(input.startDate), endDate: dbDate(end), reason: input.reason, createdById: requestContext().actorId ?? null },
      });
      await tx.membership.update({ where: { id }, data: { endDate: dbDate(addDays(isoDate(m.endDate), input.days)) } });
      await this.audit.record({ action: "membership.freeze", entityType: "membership", entityId: id, after: { ...input, endDate: end } }, tx);
    });
    return this.get(id);
  }

  async endFreeze(id: string, freezeId: string): Promise<MembershipSummary> {
    const m = await this.find(id);
    const freeze = m.freezes.find((f) => f.id === freezeId);
    if (!freeze || freezeDays(freeze) === 0) throw new NotFoundException({ message: "Freeze not found.", code: "not_found" });
    const today = businessToday();
    const start = isoDate(freeze.startDate);
    const end = isoDate(freeze.endDate);
    if (end < today) throw new BadRequestException({ message: "That freeze is already over.", code: "freeze_over" });

    const originalDays = freezeDays(freeze);
    const newEnd = start < today ? addDays(today, -1) : start;
    const keptDays = start < today ? daysBetween(start, newEnd) + 1 : 0;
    const returned = originalDays - keptDays;

    await this.prisma.$transaction(async (tx) => {
      await tx.membershipFreeze.update({ where: { id: freezeId }, data: { endDate: dbDate(newEnd), endedEarlyAt: new Date() } });
      await tx.membership.update({ where: { id }, data: { endDate: dbDate(addDays(isoDate(m.endDate), -returned)) } });
      await this.audit.record({ action: "membership.unfreeze", entityType: "membership", entityId: id, meta: { freezeId, daysReturned: returned } }, tx);
    });
    return this.get(id);
  }

  async cancel(id: string, reason: string): Promise<MembershipSummary> {
    const m = await this.find(id);
    if (m.state === "cancelled") throw new BadRequestException({ message: "Already cancelled.", code: "membership_cancelled" });
    const before = toMembershipSummary(m);
    await this.prisma.$transaction(async (tx) => {
      await tx.membership.update({ where: { id }, data: { state: "cancelled", cancelledAt: new Date(), cancelReason: reason } });
      await this.audit.record({ action: "membership.cancel", entityType: "membership", entityId: id, before: snapshot(before), meta: { reason, wasPaid: m.state === "active" } }, tx);
    });
    return this.get(id);
  }

  bestFor(memberships: MembershipRow[], today = businessToday()): MembershipRow | undefined {
    const rank = (m: MembershipRow) => ({ active: 0, frozen: 1, scheduled: 2, pending_payment: 3, expired: 4, cancelled: 5 })[membershipStatus(m, today)];
    return [...memberships].sort((a, b) => rank(a) - rank(b) || b.endDate.getTime() - a.endDate.getTime())[0];
  }

  isFrozenOn(m: MembershipRow, today: string) {
    return activeFreeze(m, today);
  }
}
