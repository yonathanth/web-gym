import { Global, Module } from "@nestjs/common";
import { ENV } from "../config/config.module.js";
import type { Env } from "../config/env.js";
import { FiscalController } from "./fiscal.controller.js";
import { FISCAL_PROVIDER, type FiscalProvider } from "./fiscal.provider.js";
import { FiscalService } from "./fiscal.service.js";
import { ManualFiscal } from "./manual.provider.js";
import { FiscalSimulator } from "./simulator.provider.js";

@Global()
@Module({
  controllers: [FiscalController],
  providers: [
    FiscalService,
    {
      provide: FISCAL_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): FiscalProvider | null => {
        if (env.FISCAL_PROVIDER === "manual") return new ManualFiscal();
        return env.FISCAL_PROVIDER === "simulator" ? new FiscalSimulator(env.FISCAL_SIMULATOR_MODE) : null;
      },
    },
  ],
  exports: [FiscalService],
})
export class FiscalModule {}
