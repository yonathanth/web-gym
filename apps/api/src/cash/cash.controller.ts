import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { cashMovementSchema, closeDrawerSchema, forceCloseDrawerSchema, openDrawerSchema, type DrawerDetail, type DrawerReport, type DrawerSummary } from "@gym/shared";
import { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequireAnyPermission, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { CashService } from "./cash.service.js";
import { DrawerReportService } from "./drawer-report.service.js";

const listQuery = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), status: z.enum(["open", "closed"]).optional() });

@Controller("drawers")
export class CashController {
  constructor(
    private readonly cash: CashService,
    private readonly reports: DrawerReportService,
  ) {}

  @RequireAnyPermission("cash.operate", "cash.view", "cash.manage")
  @Get(":id/report")
  report(@Param("id", ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext): Promise<DrawerReport> {
    return this.reports.report(id, auth);
  }

  @RequireAnyPermission("cash.operate", "sales.create")
  @Get("mine")
  async mine(@CurrentAuth() auth: AuthContext): Promise<{ drawer: DrawerSummary | null }> {
    return { drawer: await this.cash.mine(auth) };
  }

  @RequirePermission("cash.operate")
  @Post("open")
  open(@Body(new ZodPipe(openDrawerSchema)) body: z.output<typeof openDrawerSchema>, @CurrentAuth() auth: AuthContext): Promise<DrawerSummary> {
    return this.cash.open(auth, body.openingFloat);
  }

  @RequirePermission("cash.operate")
  @Post(":id/close")
  @HttpCode(HttpStatus.OK)
  close(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(closeDrawerSchema)) body: z.output<typeof closeDrawerSchema>, @CurrentAuth() auth: AuthContext): Promise<DrawerSummary> {
    return this.cash.close(id, body, auth, false);
  }

  @RequirePermission("cash.manage")
  @Post(":id/force-close")
  @HttpCode(HttpStatus.OK)
  forceClose(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(forceCloseDrawerSchema)) body: z.output<typeof forceCloseDrawerSchema>,
    @CurrentAuth() auth: AuthContext,
  ): Promise<DrawerSummary> {
    return this.cash.close(id, body, auth, true);
  }

  @RequirePermission("cash.manage")
  @Post(":id/movements")
  movement(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(cashMovementSchema)) body: z.output<typeof cashMovementSchema>, @CurrentAuth() auth: AuthContext): Promise<DrawerDetail> {
    return this.cash.movement(id, body, auth);
  }

  @RequireAnyPermission("cash.view", "cash.manage")
  @Get()
  list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>, @CurrentAuth() auth: AuthContext): Promise<DrawerSummary[]> {
    return this.cash.list(q, auth);
  }

  @RequireAnyPermission("cash.operate", "cash.view", "cash.manage")
  @Get(":id")
  detail(@Param("id", ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext): Promise<DrawerDetail> {
    return this.cash.detail(id, auth);
  }
}
