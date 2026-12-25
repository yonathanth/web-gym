import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { companySchema, type CompanySummary } from "@gym/shared";
import { z } from "zod";
import { RequireAnyPermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { CompaniesService } from "./companies.service.js";

const listQuery = z.object({ archived: z.enum(["true", "false"]).default("false").transform((v) => v === "true"), search: z.string().trim().max(100).optional() });

@Controller("companies")
export class CompaniesController {
  constructor(private readonly service: CompaniesService) {}

  @RequireAnyPermission("members.view", "sales.create")
  @Get()
  list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>): Promise<CompanySummary[]> {
    return this.service.list(q.archived, q.search);
  }

  @RequireAnyPermission("members.manage")
  @Post()
  create(@Body(new ZodPipe(companySchema)) body: z.output<typeof companySchema>): Promise<CompanySummary> {
    return this.service.create(body);
  }

  @RequireAnyPermission("members.manage")
  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(companySchema)) body: z.output<typeof companySchema>): Promise<CompanySummary> {
    return this.service.update(id, body);
  }

  @RequireAnyPermission("members.manage")
  @Post(":id/archive")
  @HttpCode(HttpStatus.OK)
  archive(@Param("id", ParseUUIDPipe) id: string): Promise<CompanySummary> {
    return this.service.setArchived(id, true);
  }

  @RequireAnyPermission("members.manage")
  @Post(":id/restore")
  @HttpCode(HttpStatus.OK)
  restore(@Param("id", ParseUUIDPipe) id: string): Promise<CompanySummary> {
    return this.service.setArchived(id, false);
  }
}
