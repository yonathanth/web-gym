import { z } from "zod";
import { addDays } from "./dates.js";
import { toSantim } from "./money.js";

export const DATE_FORMATS = { dmy: "Day/month/year (31/12/2026)", mdy: "Month/day/year (12/31/2026)", ethiopian: "Ethiopian day/month/year (22/04/2019)" } as const;
export type DateFormat = keyof typeof DATE_FORMATS;

export const IMPORT_FIELDS = {
  fullName: "Full name",
  phone: "Phone",
  gender: "Gender",
  registeredOn: "Registration date",
  service: "Plan or service",
  startDate: "Start date",
  endDate: "End date",
  invoiceNumber: "Paper invoice number",
  invoiceDate: "Invoice date",
  amount: "Amount paid (ETB)",
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;
export type ImportRow = Record<ImportField, string>;

const HEADINGS: Record<ImportField, RegExp> = {
  fullName: /^(full ?|member ?|customer ?|client ?)?names?$|^(member|customer|client)$|ስም/i,
  phone: /phone|mobile|^tel|ስልክ/i,
  gender: /gender|^sex$|ጾታ|ፆታ/i,
  registeredOn: /regist|joined|join date|sign.?up|^date$/i,
  service: /service|plan|package|membership( type)?$/i,
  startDate: /start|^from$/i,
  endDate: /end|expir|valid (until|to)|^to$/i,
  invoiceNumber: /(invoice|receipt|fs|bill|voucher).*(no|num|#|id)|^(invoice|receipt)$|ደረሰኝ/i,
  invoiceDate: /(invoice|receipt|payment|paid).*date/i,
  amount: /amount|price|paid|total|fee|birr|ዋጋ/i,
};

export function guessColumns(headings: string[]): Partial<Record<ImportField, number>> {
  const result: Partial<Record<ImportField, number>> = {};
  const used = new Set<number>();
  const order: ImportField[] = ["invoiceDate", "invoiceNumber", "startDate", "endDate", "registeredOn", "phone", "gender", "amount", "service", "fullName"];
  for (const field of order) {
    const i = headings.findIndex((h, n) => !used.has(n) && HEADINGS[field].test(h.trim()));
    if (i >= 0) {
      result[field] = i;
      used.add(i);
    }
  }
  return result;
}

export function ethiopianToIso(year: number, month: number, day: number): string | null {
  const days = month === 13 ? (year % 4 === 3 ? 6 : 5) : 30;
  if (month < 1 || month > 13 || day < 1 || day > days) return null;
  // 1 Meskerem 2000 was 12 September 2007.
  const leapDays = Math.floor(year / 4) - 500;
  return addDays("2007-09-12", (year - 2000) * 365 + leapDays + (month - 1) * 30 + day - 1);
}

function realDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}

export function readDate(text: string, format: DateFormat): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text.trim());
  if (iso) return realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const parts = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})(?:\s+(?:\d|ዓ|G|E).*)?$/.exec(text.trim());
  if (!parts) return null;
  const [a, b] = [Number(parts[1]), Number(parts[2])];
  const year = Number(parts[3]) + (parts[3]!.length === 2 ? 2000 : 0);
  if (format === "ethiopian") return ethiopianToIso(year, b, a);
  return format === "mdy" ? realDate(year, a, b) : realDate(year, b, a);
}

/** Ethiopian mobile and landline numbers as 0XXXXXXXXX; Excel often drops the leading zero. */
export function readPhone(text: string): string | null {
  const digits = text.replace(/\D/g, "").replace(/^(?:00)?2510?/, "0");
  const local = /^[1-9]\d{8}$/.test(digits) ? `0${digits}` : digits;
  return /^0[1-9]\d{8}$/.test(local) ? local : null;
}

export function readAmount(text: string): number | null {
  const cleaned = text.replace(/etb|birr|br\.?|ብር|,|\s/gi, "");
  if (!/^\d{1,8}(\.\d+)?$/.test(cleaned)) return null;
  return toSantim(Number(cleaned).toFixed(2));
}

export const readGender = (text: string) => (/^(f|female|ሴ|ሴት)$/i.test(text.trim()) ? "female" : /^(m|male|ወ|ወንድ)$/i.test(text.trim()) ? "male" : null);

export const serviceKey = (service: string) => service.trim().replace(/\s+/g, " ").toLowerCase();

export const MAX_IMPORT_ROWS = 3000;
const cell = z.string().trim().max(200).default("");

export const memberImportSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  dateFormat: z.enum(["dmy", "mdy", "ethiopian"]),
  plans: z.record(z.string().max(200), z.uuid().nullable()),
  skipInvalid: z.boolean().default(false),
  rows: z
    .array(
      z.object({
        row: z.number().int().min(1),
        fullName: cell, phone: cell, gender: cell, registeredOn: cell, service: cell, startDate: cell, endDate: cell, invoiceNumber: cell, invoiceDate: cell, amount: cell,
      }),
    )
    .min(1, "There are no rows to import")
    .max(MAX_IMPORT_ROWS, `Import at most ${MAX_IMPORT_ROWS} rows at a time`),
});
export type MemberImportInput = z.input<typeof memberImportSchema>;

export type ImportNote = { row: number; name: string; message: string };
export type ImportSummary = {
  newMembers: number;
  existingMembers: number;
  memberships: number;
  activeMemberships: number;
  invoices: number;
  invoiceTotal: number;
  firstDate: string | null;
  lastDate: string | null;
};
export type ImportPreviewRow = { row: number; fullName: string; phone: string | null; joined: string; plan: string | null; startDate: string | null; endDate: string | null; invoiceNumber: string | null; amount: number | null };
export type ImportPreview = { summary: ImportSummary; errors: ImportNote[]; warnings: ImportNote[]; sample: ImportPreviewRow[] };
export type MemberImportEntry = { id: string; fileName: string; createdAt: string; by: string; undoneAt: string | null; summary: ImportSummary };

export type PastInvoiceEntry = { id: string; number: string | null; date: string; service: string; amount: number | null; member: { id: string; fullName: string; memberNumber: string } };
export type PastInvoiceList = { entries: PastInvoiceEntry[]; count: number; total: number };
export const pastInvoiceQuerySchema = z.object({ search: z.string().trim().max(100).optional() });
