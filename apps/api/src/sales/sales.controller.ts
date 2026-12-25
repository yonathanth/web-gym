import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  couponCodeSchema,
  createSaleSchema,
  debitNoteSchema,
  refundSchema,
  saleListQuerySchema,
  salePaymentSchema,
  voidSchema,
  type CreditSaleEntry,
  type PendingMembership,
  type PosCatalog,
  type PromotionOffer,
  type SaleDetail,
  type SalePage,
} from "@gym/shared";
import { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequireAnyPermission, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { PromotionsService } from "../promotions/promotions.service.js";
import { PosService } from "./pos.service.js";
import { SalesService } from "./sales.service.js";

const APPROVAL_LIMIT = { default: { limit: 20, ttl: 60_000 } };
const pendingQuery = z.object({ search: z.string().trim().max(100).optional(), memberId: z.uuid().optional() });

@Controller("pos")
export class PosController {
  constructor(
    private readonly pos: PosService,
    private readonly promotions: PromotionsService,
  ) {}

  @RequirePermission("sales.create")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get("coupons/:code")
  coupon(@Param("code", new ZodPipe(couponCodeSchema)) code: string): Promise<PromotionOffer> {
    return this.promotions.coupon(code);
  }

  @RequirePermission("sales.create")
  @Get("catalog")
  catalog(): Promise<PosCatalog> {
    return this.pos.catalog();
  }

  @RequirePermission("sales.create")
  @Get("pending-memberships")
  pending(@Query(new ZodPipe(pendingQuery)) q: z.output<typeof pendingQuery>): Promise<PendingMembership[]> {
    return this.pos.pendingMemberships(q.search, q.memberId);
  }
}

@Controller("sales")
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @RequirePermission("sales.view")
  @Get()
  list(@Query(new ZodPipe(saleListQuerySchema)) query: z.output<typeof saleListQuerySchema>, @CurrentAuth() auth: AuthContext): Promise<SalePage> {
    return this.sales.list(query, auth);
  }

  @RequirePermission("sales.credit")
  @Get("credit")
  credit(): Promise<CreditSaleEntry[]> {
    return this.sales.creditSales();
  }

  @RequireAnyPermission("sales.view", "sales.create")
  @Get(":id")
  detail(@Param("id", ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext): Promise<SaleDetail> {
    return this.sales.detail(id, auth);
  }

  @RequirePermission("sales.create")
  @Post()
  create(@Body(new ZodPipe(createSaleSchema)) body: z.output<typeof createSaleSchema>, @CurrentAuth() auth: AuthContext): Promise<SaleDetail> {
    return this.sales.create(body, auth);
  }

  @RequirePermission("sales.credit")
  @Post(":id/payments")
  @HttpCode(HttpStatus.OK)
  pay(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(salePaymentSchema)) body: z.output<typeof salePaymentSchema>, @CurrentAuth() auth: AuthContext): Promise<SaleDetail> {
    return this.sales.pay(id, body, auth);
  }

  @RequirePermission("sales.debit")
  @Post(":id/debit-notes")
  @HttpCode(HttpStatus.OK)
  debit(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(debitNoteSchema)) body: z.output<typeof debitNoteSchema>, @CurrentAuth() auth: AuthContext): Promise<SaleDetail> {
    return this.sales.debit(id, body, auth);
  }

  @RequirePermission("sales.refund")
  @Throttle(APPROVAL_LIMIT)
  @Post(":id/refund")
  @HttpCode(HttpStatus.OK)
  refund(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(refundSchema)) body: z.output<typeof refundSchema>, @CurrentAuth() auth: AuthContext): Promise<SaleDetail> {
    return this.sales.refund(id, body, auth);
  }

  @RequirePermission("sales.void")
  @Throttle(APPROVAL_LIMIT)
  @Post(":id/void")
  @HttpCode(HttpStatus.OK)
  void(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(voidSchema)) body: z.output<typeof voidSchema>, @CurrentAuth() auth: AuthContext): Promise<SaleDetail> {
    return this.sales.void(id, body, auth);
  }
}
