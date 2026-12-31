"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addDays, businessToday, withheldAmount, type CreateSaleInput, type SaleDetail } from "@gym/shared";
import { CheckCircle2, Printer } from "lucide-react";
import { useState } from "react";
import { PaymentEditor, rowsTotal, toPayments, WithholdingFields, withholdingRate, NO_WITHHOLDING, type PaymentRow } from "@/components/finance/finance-ui";
import { LinkInvoiceForm } from "@/components/finance/link-invoice";
import { Button, ButtonLink, Chip } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { birrInput, money } from "@/lib/money";
import { useCan } from "@/lib/session";

export function CheckoutDialog({ total, net, sale, onClose, onDone }: { total: number; net: number; sale: Omit<CreateSaleInput, "payments" | "cashTendered">; onClose: () => void; onDone: () => void }) {
  const client = useQueryClient();
  const [rows, setRows] = useState<PaymentRow[]>([{ method: "cash", amount: birrInput(total), reference: "" }]);
  const mayCredit = useCan()("sales.credit") && total > 0 && !!(sale.memberId || sale.companyId);
  const [later, setLater] = useState(false);
  const [dueDate, setDueDate] = useState(() => addDays(businessToday(), 30));
  const [withholding, setWithholding] = useState(NO_WITHHOLDING);
  const rateBp = withholdingRate(withholding);
  const withheld = rateBp ? withheldAmount(net, rateBp) : 0;
  const due = total - withheld;
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  const submit = useMutation({
    mutationFn: (body: CreateSaleInput) => api<SaleDetail>("/sales", { method: "POST", body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["pos"] });
      void client.invalidateQueries({ queryKey: ["drawers"] });
      void client.invalidateQueries({ queryKey: ["sales"] });
      void client.invalidateQueries({ queryKey: ["members"] });
      void client.invalidateQueries({ queryKey: ["memberships"] });
    },
  });

  const changeWithholding = (next: typeof withholding) => {
    const bp = withholdingRate(next);
    setWithholding(next);
    setRows((rs) => (rs.length === 1 ? [{ ...rs[0]!, amount: birrInput(total - (bp ? withheldAmount(net, bp) : 0)) }] : rs));
  };

  const pay = () => {
    if (later) {
      if (!dueDate) return setError("Pick the date it will be paid");
      setError(null);
      return submit.mutate({ ...sale, payments: [], credit: { dueDate } });
    }
    if (withholding.on && !rateBp) return setError("Enter a withholding rate like 3");
    const payments = toPayments(rows);
    if (!payments) return setError("Check the payment amounts");
    if (rowsTotal(rows) !== due) return setError(`The payments must add up to exactly ${money(due)}`);
    setError(null);
    submit.mutate({ ...sale, payments, ...(rateBp ? { withholdingRateBp: rateBp } : {}) });
  };

  const done = submit.data;
  if (done) {
    const toLink = done.fiscal?.manual && !linked ? done.fiscal.id : null;
    const passes = done.lines.flatMap((l) => l.passes);
    return (
      <Dialog
        open
        onClose={onDone}
        title="Sale complete"
        footer={
          <>
            <ButtonLink href={`/receipt/${done.id}`} variant="secondary" target="_blank">
              <Printer /> Receipt
            </ButtonLink>
            <Button variant={toLink ? "secondary" : "primary"} onClick={onDone} autoFocus>
              New sale
            </Button>
            {toLink && (
              <Button type="submit" form="link-invoice" loading={linking}>
                Link invoice
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <CheckCircle2 className="size-12 text-brand-ink" />
          <p className="font-mono text-sm text-hint">{done.number}</p>
          <p className="tabular text-3xl font-bold tracking-tight">{money(done.total)}</p>
          {done.credit && done.dueDate && <p className="text-sm font-medium text-warning">Not paid yet, due {formatDate(done.dueDate)}</p>}
          {linked && <p className="text-sm font-medium">Linked to SantimPay invoice {linked}</p>}
          {toLink && (
            <div className="mt-3 w-full rounded-xl border border-separator p-3">
              <p className="mb-2 text-left text-sm">Make the invoice in SantimPay, then link it. You can also do this later from the sale.</p>
              <LinkInvoiceForm id={toLink} formId="link-invoice" onLinked={(e) => setLinked(e.invoiceNumber)} onPending={setLinking} />
            </div>
          )}
          {passes.length > 0 && (
            <div className="mt-3 w-full rounded-xl border border-separator p-3 text-left">
              <p className="mb-1 text-sm font-medium">Day pass codes</p>
              <ul className="flex flex-wrap gap-2">
                {passes.map((p) => (
                  <li key={p.id} className="rounded-lg bg-pill px-2.5 py-1 font-mono text-sm font-semibold">
                    {p.code}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={later ? `Sell ${money(total)} on credit` : `Charge ${money(due)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button variant="brand" onClick={pay} loading={submit.isPending}>
            Complete sale
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || submit.error) && <Alert tone="danger">{error ?? (submit.error as ApiError).message}</Alert>}
        {mayCredit && (
          <div className="flex gap-2">
            <Chip selected={!later} onClick={() => setLater(false)}>
              Pay now
            </Chip>
            <Chip selected={later} onClick={() => setLater(true)}>
              Pay later
            </Chip>
          </div>
        )}
        {later ? (
          <Field label="Payment due" required hint="Record the payment on the sale when the money arrives. Memberships in this sale start right away.">
            {(p) => <Input {...p} type="date" min={businessToday()} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}
          </Field>
        ) : (
          <>
            {total > 0 && sale.companyId && <WithholdingFields value={withholding} onChange={changeWithholding} amount={withheld} />}
            {total > 0 && <PaymentEditor rows={rows} onChange={setRows} total={due} />}
          </>
        )}
      </div>
    </Dialog>
  );
}
