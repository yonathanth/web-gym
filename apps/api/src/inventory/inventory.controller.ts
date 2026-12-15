import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import {
  adjustmentSchema,
  movementQuerySchema,
  receiptSchema,
  stockCountSchema,
  type InventorySummary,
  type MovementEntry,
  type MovementPage,
  type ReceiptDetail,
  type ReceiptSummary,
} from "@gym/shared";
import type { z } from "zod";
import { RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { InventoryService } from "./inventory.service.js";

@Controller("inventory")
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @RequirePermission("inventory.view")
  @Get("summary")
  summary(): Promise<InventorySummary> {
    return this.inventory.summary();
  }

  @RequirePermission("inventory.view")
  @Get("movements")
  movements(@Query(new ZodPipe(movementQuerySchema)) query: z.output<typeof movementQuerySchema>): Promise<MovementPage> {
    return this.inventory.movements(query);
  }

  @RequirePermission("inventory.view")
  @Get("receipts")
  receipts(): Promise<ReceiptSummary[]> {
    return this.inventory.receipts();
  }

  @RequirePermission("inventory.view")
  @Get("receipts/:id")
  receipt(@Param("id", ParseUUIDPipe) id: string): Promise<ReceiptDetail> {
    return this.inventory.receipt(id);
  }

  @RequirePermission("inventory.receive")
  @Post("receipts")
  receive(@Body(new ZodPipe(receiptSchema)) body: z.output<typeof receiptSchema>): Promise<ReceiptDetail> {
    return this.inventory.receive(body);
  }

  @RequirePermission("inventory.adjust")
  @Post("adjustments")
  adjust(@Body(new ZodPipe(adjustmentSchema)) body: z.output<typeof adjustmentSchema>): Promise<MovementEntry> {
    return this.inventory.adjust(body);
  }

  @RequirePermission("inventory.adjust")
  @Post("counts")
  count(@Body(new ZodPipe(stockCountSchema)) body: z.output<typeof stockCountSchema>) {
    return this.inventory.count(body);
  }
}
