"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CreateSaleInput, SaleDetail } from "@gym/shared";
import { CheckCircle2, Printer } from "lucide-react";
import { useState } from "react";
import { PaymentEditor, rowsTotal, toPayments, type PaymentRow } from "@/components/finance/finance-ui";
import { Button, ButtonLink } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { api, type ApiError } from "@/lib/api";
import { birrInput, money, parseBirr } from "@/lib/money";

export function CheckoutDialog({ total, sale, onClose, onDone }: { total: number; sale: Omit<CreateSaleInput, "payments" | "cashTendered">; onClose: () => void; onDone: () => void }) {
  const client = useQueryClient();
  const [rows, setRows] = useState<PaymentRow[]>([{ method: "cash", amount: birrInput(total), reference: "" }]);
  const [tendered, setTendered] = useState("");
  const [error, setError] = useState<string | null>(null);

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

  const cash = rows.filter((r) => r.method === "cash").reduce((a, r) => a + (parseBirr(r.amount) ?? 0), 0);
  const tenderedAmount = tendered ? parseBirr(tendered) : cash;
  const change = tenderedAmount !== null ? tenderedAmount - cash : null;

  const pay = () => {
    const payments = toPayments(rows);
    if (!payments) return setError("Check the payment amounts");
    if (rowsTotal(rows) !== total) return setError("Payments must add up to the total");
    if (payments.some((p) => p.method !== "cash" && (p.reference?.length ?? 0) < 4)) return setError("Enter the transaction reference for non-cash payments");
    if (cash > 0 && (tenderedAmount === null || tenderedAmount < cash)) return setError("Cash received is less than the cash payment");
    setError(null);
    submit.mutate({ ...sale, payments, ...(cash > 0 && tenderedAmount !== null ? { cashTendered: tenderedAmount } : {}) });
  };

  const done = submit.data;
  if (done) {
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
            <Button onClick={onDone} autoFocus>
              New sale
            </Button>
          </>
        }
      >
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <CheckCircle2 className="size-12 text-brand-ink" />
          <p className="font-mono text-sm text-hint">{done.number}</p>
          <p className="tabular text-3xl font-bold tracking-tight">{money(done.total)}</p>
          {done.change !== null && done.change > 0 && (
            <p className="mt-2 rounded-xl bg-brand-soft px-4 py-2 text-lg font-semibold text-brand-ink">Change due {money(done.change)}</p>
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
      title={`Charge ${money(total)}`}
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
        <PaymentEditor rows={rows} onChange={setRows} total={total} />
        {cash > 0 && (
          <div className="grid grid-cols-2 items-end gap-4">
            <Field label="Cash received" hint="Leave empty for exact cash">
              {(p) => <MoneyInput {...p} value={tendered} onChange={setTendered} />}
            </Field>
            <div className="pb-6 text-right">
              <p className="text-sm text-hint">Change</p>
              <p className="tabular text-xl font-bold">{change !== null && change >= 0 ? money(change) : "—"}</p>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
