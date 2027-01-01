import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import {
  cancelSchema,
  checkInListQuerySchema,
  checkInSchema,
  createMembershipSchema,
  freezeSchema,
  memberListQuerySchema,
  memberSchema,
  membershipListQuerySchema,
  passProductSchema,
  planSchema,
  type CheckInEntry,
  type CheckInResult,
  type CheckInStats,
  type DayPassSummary,
  type MemberDetail,
  type MembershipSummary,
  type MemberStats,
  type MemberSummary,
  type PassProductSummary,
  type PlanSummary,
} from "@gym/shared";
import { z } from "zod";
import { RequireAnyPermission, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { CheckInEnabledGuard } from "../settings/check-in.guard.js";
import { CheckInService } from "./check-in.service.js";
import { DayPassesService } from "./day-passes.service.js";
import { MembersService } from "./members.service.js";
import { MembershipsService } from "./memberships.service.js";
import { PlansService } from "./plans.service.js";

const archivedFlag = z.object({ archived: z.enum(["true", "false"]).default("false").transform((v) => v === "true") });
const memberIdBody = z.object({ memberId: z.uuid() });
const dateQuery = z.object({ date: z.iso.date().optional() });

@Controller("catalog")
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @RequireAnyPermission("catalog.view", "members.view", "sales.create")
  @Get("plans")
  listPlans(@Query(new ZodPipe(archivedFlag)) q: z.output<typeof archivedFlag>): Promise<PlanSummary[]> {
    return this.plans.listPlans(q.archived);
  }

  @RequirePermission("catalog.manage")
  @Post("plans")
  createPlan(@Body(new ZodPipe(planSchema)) body: z.output<typeof planSchema>) {
    return this.plans.savePlan(null, body);
  }

  @RequirePermission("catalog.manage")
  @Patch("plans/:id")
  updatePlan(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(planSchema)) body: z.output<typeof planSchema>) {
    return this.plans.savePlan(id, body);
  }

  @RequirePermission("catalog.manage")
  @Post("plans/:id/archive")
  @HttpCode(HttpStatus.OK)
  archivePlan(@Param("id", ParseUUIDPipe) id: string) {
    return this.plans.setPlanArchived(id, true);
  }

  @RequirePermission("catalog.manage")
  @Post("plans/:id/restore")
  @HttpCode(HttpStatus.OK)
  restorePlan(@Param("id", ParseUUIDPipe) id: string) {
    return this.plans.setPlanArchived(id, false);
  }

  @RequireAnyPermission("catalog.view", "members.view", "sales.create", "checkin.operate")
  @Get("pass-types")
  listPasses(@Query(new ZodPipe(archivedFlag)) q: z.output<typeof archivedFlag>): Promise<PassProductSummary[]> {
    return this.plans.listPasses(q.archived);
  }

  @RequirePermission("catalog.manage")
  @Post("pass-types")
  createPass(@Body(new ZodPipe(passProductSchema)) body: z.output<typeof passProductSchema>) {
    return this.plans.savePass(null, body);
  }

  @RequirePermission("catalog.manage")
  @Patch("pass-types/:id")
  updatePass(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(passProductSchema)) body: z.output<typeof passProductSchema>) {
    return this.plans.savePass(id, body);
  }

  @RequirePermission("catalog.manage")
  @Post("pass-types/:id/archive")
  @HttpCode(HttpStatus.OK)
  archivePass(@Param("id", ParseUUIDPipe) id: string) {
    return this.plans.setPassArchived(id, true);
  }

  @RequirePermission("catalog.manage")
  @Post("pass-types/:id/restore")
  @HttpCode(HttpStatus.OK)
  restorePass(@Param("id", ParseUUIDPipe) id: string) {
    return this.plans.setPassArchived(id, false);
  }
}

@Controller("members")
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @RequireAnyPermission("members.view", "checkin.operate", "sales.create")
  @Get()
  list(@Query(new ZodPipe(memberListQuerySchema)) q: z.output<typeof memberListQuerySchema>): Promise<MemberSummary[]> {
    return this.members.list(q);
  }

  @RequirePermission("members.view")
  @Get("stats")
  stats(): Promise<MemberStats> {
    return this.members.stats();
  }

  @RequireAnyPermission("members.view", "checkin.operate")
  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<MemberDetail> {
    return this.members.get(id);
  }

  @RequirePermission("members.manage")
  @Post()
  create(@Body(new ZodPipe(memberSchema)) body: z.output<typeof memberSchema>): Promise<MemberDetail> {
    return this.members.create(body);
  }

  @RequirePermission("members.manage")
  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(memberSchema)) body: z.output<typeof memberSchema>): Promise<MemberDetail> {
    return this.members.update(id, body);
  }

  @RequirePermission("members.manage")
  @Post(":id/archive")
  @HttpCode(HttpStatus.OK)
  archive(@Param("id", ParseUUIDPipe) id: string): Promise<MemberDetail> {
    return this.members.setArchived(id, true);
  }

  @RequirePermission("members.manage")
  @Post(":id/restore")
  @HttpCode(HttpStatus.OK)
  restore(@Param("id", ParseUUIDPipe) id: string): Promise<MemberDetail> {
    return this.members.setArchived(id, false);
  }

  @RequireAnyPermission("members.view", "members.manage")
  @Get(":id/card")
  card(@Param("id", ParseUUIDPipe) id: string) {
    return this.members.card(id);
  }

  @RequirePermission("members.manage")
  @Post(":id/card/reissue")
  @HttpCode(HttpStatus.OK)
  reissueCard(@Param("id", ParseUUIDPipe) id: string) {
    return this.members.reissueCard(id);
  }
}

@Controller("memberships")
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @RequireAnyPermission("members.view", "sales.create")
  @Get()
  list(@Query(new ZodPipe(membershipListQuerySchema)) q: z.output<typeof membershipListQuerySchema>): Promise<MembershipSummary[]> {
    return this.memberships.list(q);
  }

  @RequireAnyPermission("members.view", "sales.create")
  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<MembershipSummary> {
    return this.memberships.get(id);
  }

  @RequirePermission("members.manage")
  @Post()
  create(@Body(new ZodPipe(createMembershipSchema)) body: z.output<typeof createMembershipSchema>): Promise<MembershipSummary> {
    return this.memberships.create(body);
  }

  @RequirePermission("members.manage")
  @Post(":id/members")
  @HttpCode(HttpStatus.OK)
  addMember(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(memberIdBody)) body: z.output<typeof memberIdBody>): Promise<MembershipSummary> {
    return this.memberships.addMember(id, body.memberId);
  }

  @RequirePermission("members.manage")
  @Delete(":id/members/:memberId")
  removeMember(@Param("id", ParseUUIDPipe) id: string, @Param("memberId", ParseUUIDPipe) memberId: string): Promise<MembershipSummary> {
    return this.memberships.removeMember(id, memberId);
  }

  @RequirePermission("members.manage")
  @Post(":id/freezes")
  @HttpCode(HttpStatus.OK)
  freeze(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(freezeSchema)) body: z.output<typeof freezeSchema>): Promise<MembershipSummary> {
    return this.memberships.freeze(id, body);
  }

  @RequirePermission("members.manage")
  @Post(":id/freezes/:freezeId/end")
  @HttpCode(HttpStatus.OK)
  endFreeze(@Param("id", ParseUUIDPipe) id: string, @Param("freezeId", ParseUUIDPipe) freezeId: string): Promise<MembershipSummary> {
    return this.memberships.endFreeze(id, freezeId);
  }

  @RequirePermission("members.manage")
  @Post(":id/cancel")
  @HttpCode(HttpStatus.OK)
  cancel(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSchema)) body: z.output<typeof cancelSchema>): Promise<MembershipSummary> {
    return this.memberships.cancel(id, body.reason);
  }
}

@Controller("check-ins")
@UseGuards(CheckInEnabledGuard)
export class CheckInsController {
  constructor(private readonly checkIns: CheckInService) {}

  @RequirePermission("checkin.operate")
  @Post()
  @HttpCode(HttpStatus.OK)
  checkIn(@Body(new ZodPipe(checkInSchema)) body: z.output<typeof checkInSchema>): Promise<CheckInResult> {
    return this.checkIns.checkIn(body);
  }

  @RequireAnyPermission("checkin.operate", "members.view")
  @Get()
  list(@Query(new ZodPipe(checkInListQuerySchema)) q: z.output<typeof checkInListQuerySchema>): Promise<CheckInEntry[]> {
    return this.checkIns.list(q);
  }

  @RequireAnyPermission("checkin.operate", "members.view", "dashboard.view")
  @Get("stats")
  stats(@Query(new ZodPipe(dateQuery)) q: z.output<typeof dateQuery>): Promise<CheckInStats> {
    return this.checkIns.stats(q.date);
  }
}

@Controller("day-passes")
export class DayPassesController {
  constructor(private readonly passes: DayPassesService) {}

  @RequireAnyPermission("checkin.operate", "members.view", "sales.view")
  @Get()
  list(@Query(new ZodPipe(dateQuery)) q: z.output<typeof dateQuery>): Promise<DayPassSummary[]> {
    return this.passes.list(q.date);
  }
}
