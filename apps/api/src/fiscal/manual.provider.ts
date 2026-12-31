import { FiscalUnavailable, type FiscalProvider } from "./fiscal.provider.js";

export class ManualFiscal implements FiscalProvider {
  readonly name = "manual";
  readonly test = false;
  readonly manual = true;

  submit(): Promise<never> {
    return Promise.reject(new FiscalUnavailable("Invoices are issued by hand in SantimPay."));
  }

  find(): Promise<"unsupported"> {
    return Promise.resolve("unsupported");
  }
}
