import type { FiscalKind } from "@gym/shared";

export const FISCAL_PROVIDER = Symbol("FISCAL_PROVIDER");

export type FiscalLine = {
  lineNo: number;
  code: string;
  name: string;
  kind: "product" | "membership" | "day_pass";
  quantity: number;
  taxRateBp: number;
  net: number;
  tax: number;
  total: number;
};

export type FiscalPayload = {
  at: string;
  buyer: { name: string } | null;
  lines: FiscalLine[];
  net: number;
  tax: number;
  total: number;
  payments: { method: string; amount: number }[];
  reason: string | null;
};

export type FiscalRequest = {
  kind: FiscalKind;
  reference: string;
  payload: FiscalPayload;
  original: { irn: string; externalId: string | null } | null;
};

export type FiscalResult = { irn: string; rrn: string | null; qr: string | null; externalId: string | null };

export interface FiscalProvider {
  readonly name: string;
  readonly test: boolean;
  submit(request: FiscalRequest): Promise<FiscalResult>;
  // "unsupported" when the provider can't be asked by our reference; a person then has to check.
  find(reference: string): Promise<FiscalResult | "not_found" | "unsupported">;
}

/** The provider definitely did not register it; sending again is safe. */
export class FiscalUnavailable extends Error {}

/** The provider refused it; sending the same thing again won't help. */
export class FiscalRejected extends Error {}
