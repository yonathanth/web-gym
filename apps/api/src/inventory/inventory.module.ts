import { Global, Module } from "@nestjs/common";
import { InventoryController } from "./inventory.controller.js";
import { InventoryService } from "./inventory.service.js";
import { StockLedger } from "./stock-ledger.js";

@Global()
@Module({
  controllers: [InventoryController],
  providers: [InventoryService, StockLedger],
  exports: [StockLedger],
})
export class InventoryModule {}
