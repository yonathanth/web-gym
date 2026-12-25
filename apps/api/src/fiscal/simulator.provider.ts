import { createHash } from "node:crypto";
import type { Env } from "../config/env.js";
import { FiscalRejected, FiscalUnavailable, type FiscalProvider, type FiscalRequest, type FiscalResult } from "./fiscal.provider.js";

export type SimulatorMode = Env["FISCAL_SIMULATOR_MODE"] | "lost_reply";

export class FiscalSimulator implements FiscalProvider {
  readonly name = "simulator";
  readonly test = true;
  readonly registered = new Map<string, FiscalResult>();
  readonly requests: FiscalRequest[] = [];
  canFind = true;

  constructor(public mode: SimulatorMode = "ok") {}

  async submit(request: FiscalRequest): Promise<FiscalResult> {
    this.requests.push(request);
    if (this.mode === "down") throw new FiscalUnavailable("The simulated provider is offline.");
    if (this.mode === "reject") throw new FiscalRejected("The simulated provider refused this document.");
    if (this.mode === "timeout") throw new Error("The simulated provider did not answer.");
    if (request.kind !== "invoice" && !request.original) throw new FiscalRejected("The original invoice is missing.");

    const hash = createHash("sha256").update(request.reference).digest("hex");
    const irn = request.kind === "cancellation" ? request.original!.irn : `test-${hash}`;
    const result: FiscalResult = {
      irn,
      rrn: request.kind === "invoice" ? `test-rrn-${hash.slice(0, 16)}` : null,
      qr: request.kind === "cancellation" ? null : `TEST ONLY ${request.reference} ${irn}`,
      externalId: `sim-${hash.slice(0, 12)}`,
    };
    this.registered.set(request.reference, result);
    if (this.mode === "lost_reply") throw new Error("The connection dropped before the reply arrived.");
    return result;
  }

  async find(reference: string): Promise<FiscalResult | "not_found" | "unsupported"> {
    if (this.mode === "down" || this.mode === "timeout") throw new FiscalUnavailable("The simulated provider is offline.");
    if (!this.canFind) return "unsupported";
    return this.registered.get(reference) ?? "not_found";
  }
}
