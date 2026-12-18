import { Controller, Get, Param, Query, Res, StreamableFile, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  membershipReportQuerySchema,
  REPORT_EXPORTS,
  reportRangeSchema,
  salesReportQuerySchema,
  type CategoryRow,
  type CheckInReport,
  type DailyReport,
  type Dashboard,
  type MembershipReport,
  type ProductRow,
  type ReportExport,
  type SalesReport,
  type VatReport,
} from "@gym/shared";
import type { Response } from "express";
import { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { CheckInEnabledGuard } from "../settings/check-in.guard.js";
import { AnalyticsService } from "./analytics.service.js";
import { ExportsService } from "./exports.service.js";

const reportName = z.enum(Object.keys(REPORT_EXPORTS) as [ReportExport, ...ReportExport[]]);
const EXPORT_LIMIT = { default: { ttl: 60_000, limit: 20 } };
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function send(res: Response, file: { filename: string; body: Buffer }) {
  res.setHeader("Content-Type", XLSX);
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.setHeader("Cache-Control", "no-store");
  return new StreamableFile(file.body);
}

@Controller("analytics")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @RequirePermission("dashboard.view")
  @Get("dashboard")
  dashboard(@CurrentAuth() auth: AuthContext): Promise<Dashboard> {
    return this.analytics.dashboard(auth);
  }

  @RequirePermission("analytics.view")
  @Get("sales")
  sales(@Query(new ZodPipe(salesReportQuerySchema)) q: z.output<typeof salesReportQuerySchema>): Promise<SalesReport> {
    return this.analytics.sales(q.from, q.to, q.groupBy);
  }

  @RequirePermission("analytics.view")
  @Get("daily")
  daily(@Query(new ZodPipe(reportRangeSchema)) q: z.output<typeof reportRangeSchema>): Promise<DailyReport> {
    return this.analytics.daily(q.from, q.to);
  }

  @RequirePermission("analytics.view")
  @Get("vat")
  vat(@Query(new ZodPipe(reportRangeSchema)) q: z.output<typeof reportRangeSchema>): Promise<VatReport> {
    return this.analytics.vat(q.from, q.to);
  }

  @RequirePermission("analytics.view")
  @Get("products")
  products(@Query(new ZodPipe(reportRangeSchema)) q: z.output<typeof reportRangeSchema>): Promise<ProductRow[]> {
    return this.analytics.products(q.from, q.to);
  }

  @RequirePermission("analytics.view")
  @Get("categories")
  categories(@Query(new ZodPipe(reportRangeSchema)) q: z.output<typeof reportRangeSchema>): Promise<CategoryRow[]> {
    return this.analytics.categories(q.from, q.to);
  }

  @RequirePermission("analytics.view")
  @Get("memberships")
  memberships(@Query(new ZodPipe(membershipReportQuerySchema)) q: z.output<typeof membershipReportQuerySchema>): Promise<MembershipReport> {
    return this.analytics.memberships(q.from, q.to, q.expiringDays);
  }

  @RequirePermission("analytics.view")
  @Get("check-ins")
  @UseGuards(CheckInEnabledGuard)
  checkIns(@Query(new ZodPipe(reportRangeSchema)) q: z.output<typeof reportRangeSchema>): Promise<CheckInReport> {
    return this.analytics.checkIns(q.from, q.to);
  }
}

@Controller("exports")
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  @RequirePermission("reports.export")
  @Throttle(EXPORT_LIMIT)
  @Get("reports/:report")
  async report(
    @Param("report", new ZodPipe(reportName)) report: ReportExport,
    @Query(new ZodPipe(reportRangeSchema)) q: z.output<typeof reportRangeSchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.exports.report(report, q.from, q.to));
  }

  @RequirePermission("members.export")
  @Throttle(EXPORT_LIMIT)
  @Get("members")
  async members(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return send(res, await this.exports.members());
  }
}
