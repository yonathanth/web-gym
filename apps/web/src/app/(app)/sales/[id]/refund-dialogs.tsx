"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { refundSettlement, refundShare, type ApprovalInput, type RefundInput, type SaleDetail, type SaleLineDetail, type VoidInput } from "@gym/shared";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { ApprovalFields, needsApproval, PaymentEditor, rowsTotal, toPayments, type PaymentRow } from "@/components/finance/finance-ui";
import { Button, IconButton } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { birrInput, money } from "@/lib/money";

const EMPTY_APPROVAL: ApprovalInput = { email: "", password: "", code: "" };

export function useSaleAction<T>(sale: SaleDetail, path: string, onClose: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: T) => api<SaleDetail>(`/sales/${sale.id}/${path}`, { method: "POST", body }),
    onSuccess: (updated) => {
      client.setQueryData(["sales", sale.id], updated);
      void client.invalidateQueries({ queryKey: ["sales", "list"] });
      void client.invalidateQueries({ queryKey: ["sales", "credit"] });
      void client.invalidateQueries({ queryKey: ["dashboard"] });
      void client.invalidateQueries({ queryKey: ["drawers"] });
      void client.invalidateQueries({ queryKey: ["finance"] });
      onClose();
    },
  });
}

function askApproval(error: unknown, current: ApprovalInput | null, set: (a: ApprovalInput) => void) {
  if (!current && needsApproval(error)) set(EMPTY_APPROVAL);
}

const cleanApproval = (a: ApprovalInput): ApprovalInput => ({ email: a.email, password: a.password, ...(a.code ? { code: a.code } : {}) });

const refundTotal = (l: SaleLineDetail, quantity: number) => refundShare({ quantity: l.quantity, net: l.net + l.charged.net, tax: l.tax + l.charged.tax }, l.refundedQuantity, quantity).total;

export function RefundDialog({ sale, onClose }: { sale: SaleDetail; onClose: () => void }) {
  const lines = sale.lines.filter((l) => l.refundedQuantity < l.quantity);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState("");
  const [rows, setRows] = useState<PaymentRow[]>([{ method: sale.payments[0]?.method ?? sale.receipts[0]?.payments[0]?.method ?? "cash", amount: "", reference: "" }]);
  const [approval, setApproval] = useState<ApprovalInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refund = useSaleAction<RefundInput>(sale, "refund", onClose);

  const total = lines.reduce((a, l) => a + (qty[l.id] ? refundTotal(l, qty[l.id]!) : 0), 0);
  const { fromDebt, payBack, withheld } = refundSettlement(sale.balance, total);
  const setLineQty = (id: string, n: number) => {
    const next = { ...qty, [id]: n };
    setQty(next);
    const t = lines.reduce((a, l) => a + (next[l.id] ? refundTotal(l, next[l.id]!) : 0), 0);
    const back = refundSettlement(sale.balance, t).payBack;
    setRows((rs) => (rs.length === 1 ? [{ ...rs[0]!, amount: back ? birrInput(back) : "" }] : rs));
  };

  const submit = () => {
    const payments = payBack ? toPayments(rows) : [];
    const picked = lines.filter((l) => qty[l.id]);
    if (!picked.length) return setError("Pick what is being refunded");
    if (!payments || (payBack > 0 && rowsTotal(rows) !== payBack)) return setError(`Payments back must add up to ${money(payBack)}`);
    if (reason.trim().length < 5) return setError("Give a reason of at least 5 characters");
    setError(null);
    refund.mutate({
      lines: picked.map((l) => ({ saleLineId: l.id, quantity: qty[l.id]!, restock: restock[l.id] ?? true })),
      reason: reason.trim(),
      payments,
      ...(approval ? { approval: cleanApproval(approval) } : {}),
    }, { onError: (e) => askApproval(e, approval, setApproval) });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Refund from ${sale.number}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={refund.isPending} disabled={total === 0 && !lines.some((l) => qty[l.id])}>
            Refund {money(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || refund.error) && <Alert tone="danger">{error ?? (refund.error as ApiError).message}</Alert>}
        <ul className="flex flex-col divide-y divide-separator rounded-xl border border-separator">
          {lines.map((l) => {
            const left = l.quantity - l.refundedQuantity;
            const n = qty[l.id] ?? 0;
            return (
              <li key={l.id} className="flex flex-col gap-1 px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{l.description}</p>
                    <p className="text-xs text-hint">
                      {left} of {l.quantity} can be refunded
                    </p>
                  </div>
                  <div className="flex items-center rounded-lg border border-separator">
                    <IconButton label="One less" className="size-8" disabled={n === 0} onClick={() => setLineQty(l.id, n - 1)}>
                      <Minus />
                    </IconButton>
                    <span className="tabular w-8 text-center text-sm font-semibold">{n}</span>
                    <IconButton label="One more" className="size-8" disabled={n >= left} onClick={() => setLineQty(l.id, n + 1)}>
                      <Plus />
                    </IconButton>
                  </div>
                </div>
                {l.kind === "product" && n > 0 && (
                  <div className="-mx-3">
                    <Checkbox label="Put back in stock" checked={restock[l.id] ?? true} onChange={(v) => setRestock((r) => ({ ...r, [l.id]: v }))} />
                  </div>
                )}
                {l.kind === "membership" && n > 0 && <p className="text-xs text-warning">The membership will be cancelled.</p>}
                {l.kind === "day_pass" && n > 0 && <p className="text-xs text-warning">Unused pass codes will be cancelled.</p>}
              </li>
            );
          })}
        </ul>
        {fromDebt > 0 && <Alert>{money(fromDebt)} comes off what the customer still owes{payBack ? "" : ", so no money is paid back"}.</Alert>}
        {withheld > 0 && <Alert>{money(withheld)} was withheld as tax and never reached you, so it isn&apos;t paid back.</Alert>}
        {payBack > 0 && <PaymentEditor rows={rows} onChange={setRows} total={payBack} label="Pay back with" />}
        <Field label="Reason" required>
          {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {approval && <ApprovalFields value={approval} onChange={setApproval} />}
      </div>
    </Dialog>
  );
}

export function VoidDialog({ sale, onClose }: { sale: SaleDetail; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [approval, setApproval] = useState<ApprovalInput | null>(null);
  const voidSale = useSaleAction<VoidInput>(sale, "void", onClose);

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Void ${sale.number}`}
      description="Cancels the whole sale: money goes back the way it was paid, stock returns, memberships and passes are cancelled."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={voidSale.isPending}
            disabled={reason.trim().length < 5}
            onClick={() => voidSale.mutate({ reason: reason.trim(), ...(approval ? { approval: cleanApproval(approval) } : {}) }, { onError: (e) => askApproval(e, approval, setApproval) })}
          >
            Void {money(sale.total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {voidSale.error && <Alert tone="danger">{(voidSale.error as ApiError).message}</Alert>}
        <Field label="Reason" required hint="At least 5 characters">
          {(p) => <Textarea {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {approval && <ApprovalFields value={approval} onChange={setApproval} />}
      </div>
    </Dialog>
  );
}
