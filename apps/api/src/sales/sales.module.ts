import { Module } from "@nestjs/common";
import { PromotionsModule } from "../promotions/promotions.module.js";
import { PosController, SalesController } from "./sales.controller.js";
import { PosService } from "./pos.service.js";
import { SettlementService } from "./settlement.service.js";
import { SalesService } from "./sales.service.js";

@Module({
  imports: [PromotionsModule],
  controllers: [PosController, SalesController],
  providers: [SalesService, SettlementService, PosService],
  exports: [SettlementService],
})
export class SalesModule {}
