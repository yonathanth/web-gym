import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { fiscalConfirmSchema, fiscalLinkSchema, fiscalListQuerySchema, fiscalRetrySchema, type FiscalEntry, type FiscalPage, type FiscalSummary } from "@gym/shared";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequireAnyPermission, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { FiscalService } from "./fiscal.service.js";

@Controller("fiscal")
export class FiscalController {
  constructor(private readonly fiscal: FiscalService) {}

  @RequirePermission("fiscal.manage")
  @Get()
  list(@Query(new ZodPipe(fiscalListQuerySchema)) q: z.output<typeof fiscalListQuerySchema>): Promise<FiscalPage> {
    return this.fiscal.list(q);
  }

  @RequirePermission("fiscal.manage")
  @Get("summary")
  summary(): Promise<FiscalSummary> {
    return this.fiscal.summary();
  }

  @RequirePermission("fiscal.manage")
  @Post(":id/retry")
  @HttpCode(HttpStatus.OK)
  retry(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(fiscalRetrySchema)) body: z.output<typeof fiscalRetrySchema>): Promise<FiscalEntry> {
    return this.fiscal.retry(id, body.notRegistered);
  }

  @RequirePermission("fiscal.manage")
  @Post(":id/confirm")
  @HttpCode(HttpStatus.OK)
  confirm(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(fiscalConfirmSchema)) body: z.output<typeof fiscalConfirmSchema>): Promise<FiscalEntry> {
    return this.fiscal.confirm(id, body);
  }

  @RequireAnyPermission("fiscal.manage", "sales.create")
  @Post(":id/link")
  @HttpCode(HttpStatus.OK)
  link(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(fiscalLinkSchema)) body: z.output<typeof fiscalLinkSchema>, @CurrentAuth() auth: AuthContext): Promise<FiscalEntry> {
    return this.fiscal.link(id, body, auth);
  }

  @RequirePermission("fiscal.manage")
  @Post(":id/unlink")
  @HttpCode(HttpStatus.OK)
  unlink(@Param("id", ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext): Promise<FiscalEntry> {
    return this.fiscal.unlink(id, auth);
  }
}
