import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { AuditModule } from "./audit/audit.module.js";
import { AuthGuard } from "./auth/auth.guard.js";
import { AuthModule } from "./auth/auth.module.js";
import { CatalogModule } from "./catalog/catalog.module.js";
import { InventoryModule } from "./inventory/inventory.module.js";
import { MembersModule } from "./members/members.module.js";
import { CashModule } from "./cash/cash.module.js";
import { FinanceModule } from "./finance/finance.module.js";
import { FiscalModule } from "./fiscal/fiscal.module.js";
import { CompaniesModule } from "./companies/companies.module.js";
import { PromotionsModule } from "./promotions/promotions.module.js";
import { SalesModule } from "./sales/sales.module.js";
import { AnalyticsModule } from "./analytics/analytics.module.js";
import { CsrfGuard } from "./auth/csrf.guard.js";
import { ClientThrottlerGuard } from "./common/throttler.guard.js";
import { AllExceptionsFilter } from "./common/all-exceptions.filter.js";
import { loggerOptions } from "./common/logger.js";
import { ConfigModule, ENV } from "./config/config.module.js";
import type { Env } from "./config/env.js";
import { HealthModule } from "./health/health.module.js";
import { ImportsModule } from "./imports/imports.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { RolesModule } from "./roles/roles.module.js";
import { SecurityModule } from "./security/security.module.js";
import { SettingsModule } from "./settings/settings.module.js";
import { UsersModule } from "./users/users.module.js";

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({ inject: [ENV], useFactory: (env: Env) => loggerOptions(env) }),
    ThrottlerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({ throttlers: [{ name: "default", ttl: 60_000, limit: env.RATE_LIMIT_PER_MINUTE }] }),
    }),
    PrismaModule,
    SecurityModule,
    AuditModule,
    AuthModule,
    HealthModule,
    ImportsModule,
    SettingsModule,
    UsersModule,
    RolesModule,
    CatalogModule,
    InventoryModule,
    MembersModule,
    FinanceModule,
    CashModule,
    FiscalModule,
    CompaniesModule,
    PromotionsModule,
    SalesModule,
    AnalyticsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: ClientThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
