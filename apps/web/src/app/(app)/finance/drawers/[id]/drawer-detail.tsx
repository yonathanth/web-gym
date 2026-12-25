"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PAYMENT_METHODS, type DrawerDetail, type PaymentMethod } from "@gym/shared";
import { ArrowDownToLine, ArrowLeft, ArrowUpFromLine, Lock, Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CloseDrawerDialog } from "@/components/finance/finance-ui";
import { Badge, Button, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { api, type ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { money, parseBirr } from "@/lib/money";
import { useCan } from "@/lib/session";

function MovementDialog({ drawer, type, onClose }: { drawer: DrawerDetail; type: "pay_in" | "pay_out"; onClose: () => void }) {
  const client = useQueryClient();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: (body: { type: string; amount: number; reason: string }) => api<DrawerDetail>(`/drawers/${drawer.id}/movements`, { method: "POST", body }),
    onSuccess: (d) => {
      client.setQueryData(["drawers", drawer.id], d);
      void client.invalidateQueries({ queryKey: ["drawers", "list"] });
      onClose();
    },
  });
  const value = parseBirr(amount);
  return (
    <Dialog
      open
      onClose={onClose}
      title={type === "pay_in" ? "Put cash in" : "Take cash out"}
      description={type === "pay_in" ? "For example change brought from the bank." : "For example a bank deposit or moving cash to the safe."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => value && save.mutate({ type, amount: value, reason: reason.trim() })} loading={save.isPending} disabled={!value || reason.trim().length < 5}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
        <Field label="Amount">{(p) => <MoneyInput {...p} autoFocus value={amount} onChange={setAmount} />}</Field>
        <Field label="Reason" hint="At least 5 characters">
          {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

export function DrawerDetailView({ id }: { id: string }) {
  const can = useCan();
  const drawer = useQuery({ queryKey: ["drawers", id], queryFn: () => api<DrawerDetail>(`/drawers/${id}`) });
  const [dialog, setDialog] = useState<"pay_in" | "pay_out" | "close" | null>(null);
  if (drawer.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!drawer.data) return <EmptyState title="Drawer not found" body={(drawer.error as ApiError | null)?.message} />;
  const d = drawer.data;
  const open = d.status === "open";
  const manage = can("cash.manage") && open;
  const rows: [string, number][] = [
    ["Starting float", d.openingFloat],
    ["Cash taken", d.cashSales],
    ["Cash refunds", d.cashRefunds],
    ["Cash put in", d.payIns],
    ["Cash taken out", -d.payOuts],
    ["Expenses paid from drawer", -d.cashExpenses],
  ];

  return (
    <>
      <Link href="/finance/drawers" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Cash drawers
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <span className="font-mono">{d.number}</span>
            {open ? <Badge tone="brand" dot>Open</Badge> : <Badge tone="ink">Closed</Badge>}
          </span>
        }
        subtitle={`${d.user.fullName} · opened ${formatDateTime(d.openedAt)}${d.closedAt ? ` · closed ${formatDateTime(d.closedAt)}${d.closedBy ? ` by ${d.closedBy.fullName}` : ""}` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {!d.blind && (
              <ButtonLink href={`/drawer-report/${d.id}`} target="_blank" variant="secondary">
                <Printer /> {open ? "X report" : "Z report"}
              </ButtonLink>
            )}
            {manage && (
              <>
                <Button variant="secondary" onClick={() => setDialog("pay_in")}>
                  <ArrowDownToLine /> Cash in
                </Button>
                <Button variant="secondary" onClick={() => setDialog("pay_out")}>
                  <ArrowUpFromLine /> Cash out
                </Button>
                <Button onClick={() => setDialog("close")}>
                  <Lock /> Force close
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Cash" description={`${d.saleCount} sales on this drawer`} />
          <dl className="flex flex-col gap-2 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="flex justify-between">
                <dt className="text-hint">{label}</dt>
                <dd className="tabular">{money(value)}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-separator pt-2 font-semibold">
              <dt>Expected in drawer</dt>
              <dd className="tabular">{d.expected === null ? "—" : money(d.expected)}</dd>
            </div>
            {!open && (
              <>
                <div className="flex justify-between">
                  <dt className="text-hint">Counted</dt>
                  <dd className="tabular">{money(d.counted ?? 0)}</dd>
                </div>
                <div className={d.variance ? "flex justify-between font-bold text-danger" : "flex justify-between font-bold text-brand-ink"}>
                  <dt>{d.variance === 0 ? "Balanced" : (d.variance ?? 0) > 0 ? "Over" : "Short"}</dt>
                  <dd className="tabular">{money(d.variance ?? 0)}</dd>
                </div>
              </>
            )}
          </dl>
          {d.note && <p className="mt-3 text-sm text-hint">Note: {d.note}</p>}
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Taken by method" description="Sales minus refunds through this drawer." />
            <dl className="flex flex-col gap-2 text-sm">
              {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
                <div key={m} className="flex justify-between">
                  <dt className="text-hint">{PAYMENT_METHODS[m]}</dt>
                  <dd className="tabular">{money(d.byMethod[m])}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <CardHeader title="Cash in and out" />
            {!d.movements.length ? (
              <p className="text-sm text-hint">None.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {d.movements.map((m) => (
                  <li key={m.id} className="flex justify-between gap-3">
                    <span>
                      {m.reason}
                      <span className="block text-xs text-hint">
                        {formatDateTime(m.at)} · {m.by?.fullName}
                      </span>
                    </span>
                    <span className="tabular font-medium">{m.type === "pay_in" ? money(m.amount) : `−${money(m.amount)}`}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {(dialog === "pay_in" || dialog === "pay_out") && <MovementDialog drawer={d} type={dialog} onClose={() => setDialog(null)} />}
      {dialog === "close" && <CloseDrawerDialog drawer={d} force onClose={() => setDialog(null)} />}
    </>
  );
}
