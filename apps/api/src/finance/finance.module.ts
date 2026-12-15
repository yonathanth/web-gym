import { Global, Module } from "@nestjs/common";
import { ExpensesService } from "./expenses.service.js";
import { ExpensesController, FinanceController } from "./finance.controller.js";
import { FinanceService } from "./finance.service.js";
import { PostingLock } from "./posting.js";

@Global()
@Module({
  controllers: [FinanceController, ExpensesController],
  providers: [PostingLock, FinanceService, ExpensesService],
  exports: [PostingLock],
})
export class FinanceModule {}
