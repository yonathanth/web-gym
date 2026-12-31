import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { memberImportSchema, pastInvoiceQuerySchema, type ImportPreview, type MemberImportEntry, type PastInvoiceList } from "@gym/shared";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { ImportsService } from "./imports.service.js";

@Controller("imports/members")
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @RequirePermission("settings.manage", "members.manage")
  @Get()
  list(): Promise<MemberImportEntry[]> {
    return this.imports.list();
  }

  @RequirePermission("settings.manage", "members.manage")
  @Post("preview")
  @HttpCode(HttpStatus.OK)
  preview(@Body(new ZodPipe(memberImportSchema)) body: z.output<typeof memberImportSchema>): Promise<ImportPreview> {
    return this.imports.preview(body);
  }

  @RequirePermission("settings.manage", "members.manage")
  @Post()
  run(@Body(new ZodPipe(memberImportSchema)) body: z.output<typeof memberImportSchema>, @CurrentAuth() auth: AuthContext): Promise<MemberImportEntry> {
    return this.imports.run(body, auth);
  }

  @RequirePermission("settings.manage", "members.manage")
  @Post(":id/undo")
  @HttpCode(HttpStatus.OK)
  undo(@Param("id", ParseUUIDPipe) id: string): Promise<MemberImportEntry> {
    return this.imports.undo(id);
  }
}

@Controller("past-invoices")
export class PastInvoicesController {
  constructor(private readonly imports: ImportsService) {}

  @RequirePermission("sales.view_all")
  @Get()
  list(@Query(new ZodPipe(pastInvoiceQuerySchema)) q: z.output<typeof pastInvoiceQuerySchema>): Promise<PastInvoiceList> {
    return this.imports.pastInvoices(q.search);
  }
}
