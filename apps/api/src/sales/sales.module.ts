import { Module } from "@nestjs/common";
import { PosController, SalesController } from "./sales.controller.js";
import { PosService } from "./pos.service.js";
import { SalesService } from "./sales.service.js";

@Module({
  controllers: [PosController, SalesController],
  providers: [SalesService, PosService],
})
export class SalesModule {}
