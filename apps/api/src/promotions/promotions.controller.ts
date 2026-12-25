import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { promotionSchema, type PromotionSummary } from "@gym/shared";
import { z } from "zod";
import { RequireAnyPermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { PromotionsService } from "./promotions.service.js";

const listQuery = z.object({ archived: z.enum(["true", "false"]).default("false").transform((v) => v === "true") });

@Controller("promotions")
export class PromotionsController {
  constructor(private readonly service: PromotionsService) {}

  @RequireAnyPermission("catalog.view")
  @Get()
  list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>): Promise<PromotionSummary[]> {
    return this.service.list(q.archived);
  }

  @RequireAnyPermission("catalog.manage")
  @Post()
  create(@Body(new ZodPipe(promotionSchema)) body: z.output<typeof promotionSchema>): Promise<PromotionSummary> {
    return this.service.create(body);
  }

  @RequireAnyPermission("catalog.manage")
  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(promotionSchema)) body: z.output<typeof promotionSchema>): Promise<PromotionSummary> {
    return this.service.update(id, body);
  }

  @RequireAnyPermission("catalog.manage")
  @Post(":id/archive")
  @HttpCode(HttpStatus.OK)
  archive(@Param("id", ParseUUIDPipe) id: string): Promise<PromotionSummary> {
    return this.service.setArchived(id, true);
  }

  @RequireAnyPermission("catalog.manage")
  @Post(":id/restore")
  @HttpCode(HttpStatus.OK)
  restore(@Param("id", ParseUUIDPipe) id: string): Promise<PromotionSummary> {
    return this.service.setArchived(id, false);
  }
}
