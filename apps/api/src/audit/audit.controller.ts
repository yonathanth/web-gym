import { Controller, Get, Query, Res, StreamableFile } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { auditExportQuerySchema, auditQuerySchema, businessToday, type AuditPage, type AuditVerifyResponse } from "@gym/shared";
import type { Response } from "express";
import type { z } from "zod";
import { RequirePermission } from "../auth/decorators.js";
import { workbook } from "../common/xlsx.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { AuditService } from "./audit.service.js";

const CELL_MAX = 32_000;
const json = (v: unknown) => (v === null || v === undefined ? "" : JSON.stringify(v).slice(0, CELL_MAX));
const addis = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

@Controller("audit")
@RequirePermission("audit.view")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query(new ZodPipe(auditQuerySchema)) query: z.output<typeof auditQuerySchema>): Promise<AuditPage> {
    return this.audit.list(query);
  }

  @Get("verify")
  async verify(): Promise<AuditVerifyResponse> {
    const result = await this.audit.verify();
    await this.audit.record({ action: "audit.verified", meta: result });
    return result;
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Get("export")
  async export(@Query(new ZodPipe(auditExportQuerySchema)) query: z.output<typeof auditExportQuerySchema>, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { rows, truncated } = await this.audit.exportRows(query);
    await this.audit.record({ action: "export.audit", entityType: "audit_log", after: { ...query, rows: rows.length, truncated } });
    const filters = Object.entries(query).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(", ") || "no filters";
    const body = workbook([
      {
        name: "Audit log",
        title: "Audit log",
        subtitle: `${filters} · ${rows.length} entries${truncated ? " (limit reached, narrow the filters)" : ""} · times are Addis Ababa`,
        columns: [
          { header: "#", width: 8 }, { header: "Time", width: 20 }, { header: "Action", width: 24 }, { header: "By", width: 22 }, { header: "Email", width: 26 },
          { header: "Entity", width: 14 }, { header: "Entity id", width: 38 }, { header: "IP", width: 16 }, { header: "Request id", width: 38 },
          { header: "Before", width: 40 }, { header: "After", width: 40 }, { header: "Details", width: 40 }, { header: "Hash", width: 66 },
        ],
        rows: rows.map((r) => [
          Number(r.id), addis.format(r.at).replace(",", ""), r.action, r.actor?.fullName ?? "", r.actor?.email ?? "", r.entityType ?? "", r.entityId ?? "",
          r.ip ?? "", r.requestId ?? "", json(r.before), json(r.after), json(r.meta), r.hash,
        ]),
      },
    ]);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="audit-log-${businessToday()}.xlsx"`);
    res.setHeader("Cache-Control", "no-store");
    return new StreamableFile(body);
  }
}
