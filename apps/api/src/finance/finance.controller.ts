import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { closeDaySchema, expenseListQuerySchema, expenseSchema, reverseSchema, type DayListEntry, type DaySummary, type ExpenseEntry } from "@gym/shared";
import { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequireAnyPermission, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { ExpensesService } from "./expenses.service.js";
import { FinanceService } from "./finance.service.js";

const dateParam = z.iso.date();
const rangeQuery = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });

@Controller("finance")
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @RequirePermission("finance.view")
  @Get("days")
  days(@Query(new ZodPipe(rangeQuery)) q: z.output<typeof rangeQuery>): Promise<DayListEntry[]> {
    return this.finance.days(q.from, q.to);
  }

  @RequirePermission("finance.view")
  @Get("days/:date")
  day(@Param("date", new ZodPipe(dateParam)) date: string): Promise<DaySummary> {
    return this.finance.day(date);
  }

  @RequirePermission("finance.close")
  @Post("days/:date/close")
  @HttpCode(HttpStatus.OK)
  close(@Param("date", new ZodPipe(dateParam)) date: string, @Body(new ZodPipe(closeDaySchema)) body: z.output<typeof closeDaySchema>, @CurrentAuth() auth: AuthContext): Promise<DaySummary> {
    return this.finance.close(date, body.note ?? null, auth);
  }
}

@Controller("expenses")
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @RequireAnyPermission("finance.view", "expenses.manage")
  @Get()
  list(@Query(new ZodPipe(expenseListQuerySchema)) q: z.output<typeof expenseListQuerySchema>): Promise<ExpenseEntry[]> {
    return this.expenses.list(q);
  }

  @RequirePermission("expenses.manage")
  @Post()
  create(@Body(new ZodPipe(expenseSchema)) body: z.output<typeof expenseSchema>, @CurrentAuth() auth: AuthContext): Promise<ExpenseEntry> {
    return this.expenses.create(body, auth);
  }

  @RequirePermission("expenses.manage")
  @Post(":id/reverse")
  @HttpCode(HttpStatus.OK)
  reverse(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(reverseSchema)) body: z.output<typeof reverseSchema>, @CurrentAuth() auth: AuthContext): Promise<ExpenseEntry> {
    return this.expenses.reverse(id, body.reason, auth);
  }
}
