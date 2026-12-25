"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { businessToday, PAYMENT_METHODS, type DaySummary, type PaymentMethod } from "@gym/shared";
import { ArrowLeft, Lock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, PageHeader, Skeleton, StatCard, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Textarea } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

export function DayDetailView({ date }: { date: string }) {
  const can = useCan();
  const client = useQueryClient();
  const day = useQuery({ queryKey: ["finance", "day", date], queryFn: () => api<DaySummary>(`/finance/days/${date}`) });
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState("");
  const close = useMutation({
    mutationFn: () => api<DaySummary>(`/finance/days/${date}/close`, { method: "POST", body: { note: note.trim() || null } }),
    onSuccess: (d) => {
      client.setQueryData(["finance", "day", date], d);
      void client.invalidateQueries({ queryKey: ["finance", "days"] });
      setConfirm(false);
    },
  });

  if (day.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!day.data) return <EmptyState title="Day not found" body={(day.error as ApiError | null)?.message} />;
  const d = day.data;
  const paid = Object.values(d.payments).reduce((a, b) => a + b, 0);
  const explained = paid + d.withheld + d.creditChange;
  const methods = (Object.keys(PAYMENT_METHODS) as PaymentMethod[]).filter((m) => d.payments[m] || d.expenses.byMethod[m]);

  return (
    <>
      <Link href="/finance" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Days
      </Link>
      <PageHeader
        title={formatDate(d.date)}
        subtitle={d.closed ? `Closed ${formatDateTime(d.closed.at)}${d.closed.by ? ` by ${d.closed.by.fullName}` : ""}${d.closed.note ? ` · ${d.closed.note}` : ""}` : "Open: sales and refunds can still post to this day."}
        actions={
          d.closed ? (
            <Badge tone="ink">
              <Lock className="size-3" /> Closed
            </Badge>
          ) : (
            can("finance.close") &&
            d.date <= businessToday() && (
              <Button onClick={() => setConfirm(true)}>
                <Lock /> Close day
              </Button>
            )
          )
        }
      />

      {!d.closed && d.openDrawers > 0 && (
        <div className="mb-4">
          <Alert tone="warning">
            {d.openDrawers} cash drawer{d.openDrawers === 1 ? " is" : "s are"} still open. Every drawer must be closed before the day can be closed.
          </Alert>
        </div>
      )}
      {explained !== d.netSales && (
        <div className="mb-4">
          <Alert tone="danger">Payments and credit ({money(explained)}) don&apos;t match net sales ({money(d.netSales)}). Contact support before closing.</Alert>
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Net sales" value={money(d.netSales)} hint={`${d.sales.count} sales`} />
        <StatCard label="VAT collected" value={money(d.netTax)} />
        <StatCard label="Refunds" value={money(d.refunds.total)} hint={`${d.refunds.count} refunds and voids`} />
        <StatCard label="Discounts" value={money(d.sales.discount)} />
        <StatCard label="Expenses" value={money(d.expenses.total)} hint={`${d.expenses.count} entries`} />
        <StatCard label="Cash over / short" value={money(d.cashVariance)} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Money by method" description="Payments in minus refunds out, and expenses paid." />
          <Table className="border-0 shadow-none">
            <THead>
              <tr>
                <Th>Method</Th>
                <Th className="text-right">Sales net</Th>
                <Th className="text-right">Expenses</Th>
              </tr>
            </THead>
            <TBody>
              {methods.map((m) => (
                <Tr key={m}>
                  <Td>{PAYMENT_METHODS[m]}</Td>
                  <Td className="tabular text-right font-medium">{money(d.payments[m])}</Td>
                  <Td className="tabular text-right text-hint">{d.expenses.byMethod[m] ? money(d.expenses.byMethod[m]) : "—"}</Td>
                </Tr>
              ))}
              <tr className="border-t border-separator font-semibold">
                <Td>Total</Td>
                <Td className="tabular text-right">{money(paid)}</Td>
                <Td className="tabular text-right">{money(d.expenses.total)}</Td>
              </tr>
            </TBody>
          </Table>
          {(d.withheld !== 0 || d.creditChange !== 0) && (
            <dl className="mt-3 flex flex-col gap-1.5 text-sm">
              {d.creditChange !== 0 && (
                <div className="flex justify-between">
                  <dt className="text-hint">{d.creditChange > 0 ? "Added to what customers owe" : "Old credit collected"}</dt>
                  <dd className="tabular">{money(d.creditChange)}</dd>
                </div>
              )}
              {d.withheld !== 0 && (
                <div className="flex justify-between">
                  <dt className="text-hint">Tax withheld by companies</dt>
                  <dd className="tabular">{money(d.withheld)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-separator pt-1.5 font-semibold">
                <dt>Net sales</dt>
                <dd className="tabular">{money(explained)}</dd>
              </div>
            </dl>
          )}
          {d.debitNotes.count > 0 && (
            <p className="mt-3 text-sm text-hint">
              Includes {d.debitNotes.count} debit note{d.debitNotes.count === 1 ? "" : "s"}: <span className="tabular font-medium text-text">{money(d.debitNotes.total)}</span>
            </p>
          )}
          <p className="mt-3 text-sm text-hint">
            Cost of goods sold: <span className="tabular font-medium text-text">{money(d.costOfGoods)}</span>
          </p>
        </Card>

        <Card>
          <CardHeader title="Cash drawers" description="Drawers opened on this day." />
          {!d.drawers.length ? (
            <p className="text-sm text-hint">No drawers were opened.</p>
          ) : (
            <Table className="border-0 shadow-none">
              <THead>
                <tr>
                  <Th>Drawer</Th>
                  <Th>Staff</Th>
                  <Th className="text-right">Expected</Th>
                  <Th className="text-right">Counted</Th>
                  <Th className="text-right">Over / short</Th>
                </tr>
              </THead>
              <TBody>
                {d.drawers.map((r) => (
                  <Tr key={r.id}>
                    <Td>
                      {can(["cash.view", "cash.manage"], "any") ? (
                        <Link href={`/finance/drawers/${r.id}`} className="font-mono font-medium hover:underline">
                          {r.number}
                        </Link>
                      ) : (
                        <span className="font-mono">{r.number}</span>
                      )}
                    </Td>
                    <Td>{r.user.fullName}</Td>
                    <Td className="tabular text-right">{r.expected === null ? "—" : money(r.expected)}</Td>
                    <Td className="tabular text-right">{r.status === "open" ? <Badge tone="warning">Open</Badge> : money(r.counted ?? 0)}</Td>
                    <Td className={r.variance ? "tabular text-right font-semibold text-danger" : "tabular text-right"}>{r.variance === null ? "—" : money(r.variance)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => close.mutate()}
        title={`Close ${formatDate(d.date)}?`}
        description="This can't be undone. Nothing more can be sold, refunded or spent on this day."
        confirmLabel="Close day"
        loading={close.isPending}
        error={close.error ? (close.error as ApiError).message : null}
      >
        <Field label="Note" hint="Optional">
          {(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </ConfirmDialog>
    </>
  );
}
