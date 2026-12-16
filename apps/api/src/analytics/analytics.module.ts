import { Module } from "@nestjs/common";
import { AnalyticsController, ExportsController } from "./analytics.controller.js";
import { AnalyticsService } from "./analytics.service.js";
import { ExportsService } from "./exports.service.js";

@Module({
  controllers: [AnalyticsController, ExportsController],
  providers: [AnalyticsService, ExportsService],
})
export class AnalyticsModule {}
