import { z } from "zod";

export type FiscalKind = "invoice" | "credit_note" | "debit_note" | "cancellation" | "receipt" | "withholding";
export type FiscalState = "pending" | "sending" | "issued" | "failed" | "unconfirmed";

export const FISCAL_KINDS: Record<FiscalKind, string> = {
  invoice: "Invoice",
  credit_note: "Credit note",
  debit_note: "Debit note",
  cancellation: "Cancellation",
  receipt: "Payment receipt",
  withholding: "Withholding receipt",
};

export type FiscalInfo = {
  state: FiscalState;
  test: boolean;
  irn: string | null;
  rrn: string | null;
  rrnPending: boolean;
  qrDataUrl: string | null;
  issuedAt: string | null;
};

export type FiscalEntry = {
  id: string;
  kind: FiscalKind;
  state: FiscalState;
  reference: string;
  test: boolean;
  sale: { id: string; number: string };
  total: number;
  attempts: number;
  lastError: string | null;
  irn: string | null;
  rrn: string | null;
  createdAt: string;
  nextAttemptAt: string | null;
  issuedAt: string | null;
};

export type FiscalPage = { entries: FiscalEntry[]; nextCursor: string | null };

export type FiscalSummary = {
  provider: string | null;
  test: boolean;
  waiting: number;
  attention: number;
  oldestWaitingAt: string | null;
};

export const FISCAL_FILTERS = { attention: "Needs attention", waiting: "Waiting", issued: "Issued", all: "All" } as const;
export type FiscalFilter = keyof typeof FISCAL_FILTERS;

export const fiscalListQuerySchema = z.object({
  filter: z.enum(["attention", "waiting", "issued", "all"]).default("attention"),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const fiscalRetrySchema = z.object({ notRegistered: z.boolean().default(false) });

const optionalNumber = z
  .string()
  .trim()
  .max(100)
  .transform((v) => v || null)
  .nullable()
  .default(null);

export const fiscalConfirmSchema = z.object({
  irn: z.string().trim().regex(/^[A-Za-z0-9-]{8,100}$/, "Enter the IRN exactly as the provider shows it"),
  rrn: optionalNumber,
  externalId: optionalNumber,
});
