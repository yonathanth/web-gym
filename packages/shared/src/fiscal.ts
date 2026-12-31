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
  id: string;
  manual: boolean;
  invoiceNumber: string | null;
  verifyUrl: string | null;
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
  manual: boolean;
  invoiceNumber: string | null;
  verifyUrl: string | null;
  customer: string | null;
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
  manual: boolean;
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

export const MOR_INVOICE_URL = "https://eirmsportal.mor.gov.et/";

const blank = z
  .string()
  .trim()
  .transform((v) => v || null)
  .nullable()
  .default(null);

export const fiscalLinkSchema = z.object({
  invoiceNumber: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9/-]{0,39}$/, "Enter the document number printed on the SantimPay invoice"),
  irn: blank.pipe(z.string().regex(/^[0-9a-fA-F]{64}$/, "The IRN has 64 letters and digits").toLowerCase().nullable()),
  qr: blank.pipe(z.string().max(1000).refine((v) => v.startsWith(MOR_INVOICE_URL), "That QR code isn't from a tax invoice").nullable()),
  total: z.number().int().min(0).nullable().default(null),
});
export type FiscalLinkInput = z.input<typeof fiscalLinkSchema>;

export type InvoiceText = { invoiceNumber: string | null; irn: string | null; qr: string | null; total: number | null };

/** Reads a scanned invoice QR code, or the text copied from a SantimPay receipt page. */
export function readInvoiceText(text: string): InvoiceText {
  const total = /(?:\(Total\):|Total Price including Tax)\s*([\d,]+\.\d{2})/.exec(text)?.[1];
  return {
    invoiceNumber: /(?:Doc\.?\s?No\)?|Document No)\s*:?\s*([A-Za-z0-9/-]+)/.exec(text)?.[1] ?? null,
    irn: /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i.exec(text)?.[0].toLowerCase() ?? null,
    qr: text.split(/\s+/).find((w) => w.startsWith(MOR_INVOICE_URL)) ?? null,
    total: total ? Math.round(Number(total.replace(/,/g, "")) * 100) : null,
  };
}
