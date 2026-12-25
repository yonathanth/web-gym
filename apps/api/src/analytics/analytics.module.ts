import { Module } from "@nestjs/common";
import { SalesModule } from "../sales/sales.module.js";
import { AnalyticsController, ExportsController } from "./analytics.controller.js";
import { AnalyticsService } from "./analytics.service.js";
import { ExportsService } from "./exports.service.js";

@Module({
  imports: [SalesModule],
  controllers: [AnalyticsController, ExportsController],
  providers: [AnalyticsService, ExportsService],
})
export class AnalyticsModule {}
