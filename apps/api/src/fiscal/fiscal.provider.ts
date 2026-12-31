import type { FiscalKind } from "@gym/shared";

export const FISCAL_PROVIDER = Symbol("FISCAL_PROVIDER");

export type FiscalLine = {
  lineNo: number;
  code: string;
  name: string;
  kind: "product" | "membership" | "day_pass";
  quantity: number;
  taxRateBp: number;
  exciseRateBp: number;
  excise: number;
  hsCode: string | null;
  net: number;
  tax: number;
  total: number;
};

export type FiscalBuyer =
  | { type: "person"; name: string }
  | { type: "company"; name: string; tin: string; vatNumber: string | null; phone: string | null; email: string | null; region: string | null; city: string | null; address: string | null };

export type FiscalPayload = {
  at: string;
  buyer: FiscalBuyer | null;
  lines: FiscalLine[];
  net: number;
  tax: number;
  total: number;
  payments: { method: string; amount: number }[];
  reason: string | null;
  dueDate: string | null;
  withholding: { base: number; rateBp: number; amount: number } | null;
};

export type FiscalRequest = {
  kind: FiscalKind;
  reference: string;
  payload: FiscalPayload;
  original: { irn: string; externalId: string | null } | null;
};

// The RRN may arrive after the IRN; leave it null and the queue asks for it later through find().
export type FiscalResult = { irn: string; rrn: string | null; qr: string | null; externalId: string | null };

export interface FiscalProvider {
  readonly name: string;
  readonly test: boolean;
  // Nothing is sent: staff issue the invoice in the provider's own system and record its number here.
  readonly manual?: boolean;
  submit(request: FiscalRequest): Promise<FiscalResult>;
  // "unsupported" when the provider can't be asked by our reference; a person then has to check.
  find(reference: string): Promise<FiscalResult | "not_found" | "unsupported">;
}

/** The provider definitely did not register it; sending again is safe. */
export class FiscalUnavailable extends Error {}

/** The provider refused it; sending the same thing again won't help. */
export class FiscalRejected extends Error {}
