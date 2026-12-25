import { BadRequestException } from "@nestjs/common";
import { formatSantim, type PaymentEntry, type SaleBalance } from "@gym/shared";
import type { Prisma } from "../generated/prisma/client.js";

export type PaymentInput = { method: PaymentEntry["method"]; amount: number; reference?: string | null };

// The app database user has no UPDATE on sales, so a row lock (FOR UPDATE) is not available here.
const SALE_LOCK_NAMESPACE = 7_310_003;

export async function lockSale(tx: Prisma.TransactionClient, saleId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SALE_LOCK_NAMESPACE}::int, hashtext(${saleId}))`;
}

export const balanceSelect = {
  total: true,
  tax: true,
  payments: { select: { amount: true } },
  refunds: { select: { total: true, tax: true, withheld: true, kind: true, payments: { select: { amount: true } } } },
  debitNotes: { select: { total: true, tax: true } },
  withholding: { select: { amount: true } },
} satisfies Prisma.SaleSelect;

type BalanceRow = {
  total: number;
  payments: { amount: number }[];
  refunds: { total: number; withheld: number; payments: { amount: number }[] }[];
  debitNotes: { total: number }[];
  withholding: { amount: number } | null;
};

const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((a, r) => a + pick(r), 0);

export function balanceOf(s: BalanceRow): SaleBalance {
  const charged = s.total + sum(s.debitNotes, (d) => d.total) - sum(s.refunds, (r) => r.total);
  const received = sum(s.payments, (p) => p.amount) + sum(s.refunds, (r) => sum(r.payments, (p) => p.amount));
  const withheld = (s.withholding?.amount ?? 0) - sum(s.refunds, (r) => r.withheld);
  return { charged, received, withheld, outstanding: charged - received - withheld };
}

export function assertPaymentsMatch(payments: PaymentInput[], total: number, what: string) {
  const paid = sum(payments, (p) => p.amount);
  if (paid !== total) {
    throw new BadRequestException({ message: `Payments add up to ${formatSantim(paid)} but the ${what} is ${formatSantim(total)}.`, code: "payment_mismatch" });
  }
}
