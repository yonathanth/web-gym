import { Controller, Get, HttpCode, HttpStatus, Res } from "@nestjs/common";
import { Public } from "../auth/decorators.js";
import type { Response } from "express";
import type { HealthResponse } from "@gym/shared";
import { PrismaService } from "../prisma/prisma.service.js";

@Public()
@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const database = await this.prisma.$queryRaw`SELECT 1`.then(
      () => "up" as const,
      () => "down" as const,
    );
    if (database === "down") res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: database === "up" ? "ok" : "degraded", database, time: new Date().toISOString() };
  }
}
