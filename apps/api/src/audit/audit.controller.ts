import { Controller, Get, Query } from "@nestjs/common";
import { auditQuerySchema, type AuditPage, type AuditVerifyResponse } from "@gym/shared";
import type { z } from "zod";
import { RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { AuditService } from "./audit.service.js";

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
}
