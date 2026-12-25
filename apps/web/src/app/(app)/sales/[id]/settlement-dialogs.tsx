"use client";

import { lineAmounts, withheldAmount, type DebitNoteInput, type SaleDetail, type SalePaymentInput } from "@gym/shared";
import { useState } from "react";
import { NO_WITHHOLDING, PaymentEditor, rowsTotal, toPayments, WithholdingFields, withholdingRate, type PaymentRow } from "@/components/finance/finance-ui";
import { Button } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import type { ApiError } from "@/lib/api";
import { birrInput, money, parseBirr } from "@/lib/money";
import { useSaleAction } from "./refund-dialogs";

export function TakePaymentDialog({ sale, onClose }: { sale: SaleDetail; onClose: () => void }) {
  const owed = sale.balance.outstanding;
  const net = sale.total - sale.tax + sale.debitNotes.reduce((a, d) => a + d.total - d.tax, 0) - sale.refunds.reduce((a, r) => a + r.total - r.tax, 0);
  const [clientRef] = useState(() => crypto.randomUUID());
  const [rows, setRows] = useState<PaymentRow[]>([{ method: "bank", amount: birrInput(owed), reference: "" }]);
  const [withholding, setWithholding] = useState(NO_WITHHOLDING);
  const [error, setError] = useState<string | null>(null);
  const pay = useSaleAction<SalePaymentInput>(sale, "payments", onClose);

  const rateBp = withholdingRate(withholding);
  const withheld = rateBp ? withheldAmount(net, rateBp) : 0;
  const due = Math.max(0, owed - withheld);
  const total = rowsTotal(rows);

  const changeWithholding = (next: typeof withholding) => {
    const bp = withholdingRate(next);
    setWithholding(next);
    setRows((rs) => (rs.length === 1 ? [{ ...rs[0]!, amount: birrInput(Math.max(0, owed - (bp ? withheldAmount(net, bp) : 0))) }] : rs));
  };

  const submit = () => {
    const payments = toPayments(rows);
    if (!payments) return setError("Check the payment amounts");
    if (withholding.on && !rateBp) return setError("Enter a withholding rate like 3");
    if (total > due) return setError(`Only ${money(due)} is owed`);
    if (!payments.length && !rateBp) return setError("Enter a payment");
    setError(null);
    pay.mutate({ clientRef, payments, ...(rateBp ? { withholdingRateBp: rateBp } : {}) });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Payment for ${sale.number}`}
      description={`${money(owed)} is still owed. A part payment is fine.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="brand" onClick={submit} loading={pay.isPending}>
            Record {money(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || pay.error) && <Alert tone="danger">{error ?? (pay.error as ApiError).message}</Alert>}
        {sale.company && !sale.withholding && <WithholdingFields value={withholding} onChange={changeWithholding} amount={withheld} />}
        <PaymentEditor rows={rows} onChange={setRows} total={due} />
      </div>
    </Dialog>
  );
}

export function DebitNoteDialog({ sale, onClose }: { sale: SaleDetail; onClose: () => void }) {
  const lines = sale.lines.filter((l) => l.refundedQuantity === 0);
  const [clientRef] = useState(() => crypto.randomUUID());
  const [extra, setExtra] = useState<Record<string, { quantity: string; amount: string }>>({});
  const [reason, setReason] = useState("");
  const [rows, setRows] = useState<PaymentRow[]>([{ method: sale.payments[0]?.method ?? "cash", amount: "", reference: "" }]);
  const [error, setError] = useState<string | null>(null);
  const debit = useSaleAction<DebitNoteInput>(sale, "debit-notes", onClose);

  const entry = (id: string, max: number) => extra[id] ?? { quantity: String(max), amount: "" };
  const totalOf = (state: typeof extra) =>
    lines.reduce((a, l) => {
      const e = state[l.id];
      const gross = e ? (parseBirr(e.amount) ?? 0) * Number(e.quantity || 0) : 0;
      return a + lineAmounts(gross, l.taxRateBp, l.priceIncludesTax, l.exciseRateBp).total;
    }, 0);
  const total = totalOf(extra);

  const set = (id: string, max: number, patch: Partial<{ quantity: string; amount: string }>) => {
    const next = { ...extra, [id]: { ...entry(id, max), ...patch } };
    setExtra(next);
    const t = totalOf(next);
    setRows((rs) => (rs.length === 1 ? [{ ...rs[0]!, amount: t ? birrInput(t) : "" }] : rs));
  };

  const submit = () => {
    const picked = lines.filter((l) => (parseBirr(extra[l.id]?.amount ?? "") ?? 0) > 0);
    if (!picked.length) return setError("Enter an extra amount for at least one item");
    if (picked.some((l) => !(Number(extra[l.id]!.quantity) >= 1 && Number(extra[l.id]!.quantity) <= l.quantity))) return setError("The quantity can't be more than what was sold");
    if (reason.trim().length < 5) return setError("Give a reason of at least 5 characters");
    const payments = sale.credit ? [] : toPayments(rows);
    if (!payments || (!sale.credit && rowsTotal(rows) !== total)) return setError(`Payments must add up to ${money(total)}`);
    setError(null);
    debit.mutate({ clientRef, reason: reason.trim(), lines: picked.map((l) => ({ saleLineId: l.id, quantity: Number(extra[l.id]!.quantity), unitAmount: parseBirr(extra[l.id]!.amount)! })), payments });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Charge more on ${sale.number}`}
      description="Makes a debit note, for example when an item was priced too low."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={debit.isPending} disabled={total === 0}>
            Charge {money(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || debit.error) && <Alert tone="danger">{error ?? (debit.error as ApiError).message}</Alert>}
        <ul className="flex flex-col divide-y divide-separator rounded-xl border border-separator">
          {lines.map((l) => {
            const e = entry(l.id, l.quantity);
            return (
              <li key={l.id} className="flex flex-col gap-2 px-3 py-2.5">
                <p className="truncate text-sm font-medium">
                  {l.description} <span className="font-normal text-hint">sold {l.quantity} at {money(l.unitPrice)}</span>
                </p>
                <div className="grid grid-cols-[80px_minmax(0,1fr)] gap-2">
                  <Input aria-label={`Quantity of ${l.description}`} inputMode="numeric" value={e.quantity} onChange={(ev) => set(l.id, l.quantity, { quantity: ev.target.value.replace(/\D/g, "") })} className="tabular" />
                  <MoneyInput aria-label={`Extra per unit of ${l.description}`} value={e.amount} onChange={(v) => set(l.id, l.quantity, { amount: v })} placeholder="Extra for each" />
                </div>
                {!l.priceIncludesTax && l.taxRateBp > 0 && <p className="text-xs text-hint">VAT is added on top.</p>}
              </li>
            );
          })}
        </ul>
        {total > 0 && (sale.credit ? <Alert>{money(total)} is added to what the customer owes.</Alert> : <PaymentEditor rows={rows} onChange={setRows} total={total} />)}
        <Field label="Reason" required>
          {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}
