import { Global, Module } from "@nestjs/common";
import { CashController } from "./cash.controller.js";
import { CashService } from "./cash.service.js";
import { DrawerReportService } from "./drawer-report.service.js";

@Global()
@Module({
  controllers: [CashController],
  providers: [CashService, DrawerReportService],
  exports: [CashService],
})
export class CashModule {}
