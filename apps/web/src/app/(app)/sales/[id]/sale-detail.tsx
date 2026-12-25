"use client";

import { useQuery } from "@tanstack/react-query";
import { businessToday, PAYMENT_METHODS, type SaleDetail } from "@gym/shared";
import { ArrowLeft, Ban, Printer, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FiscalBadge, fiscalInProgress } from "@/components/finance/fiscal-ui";
import { SaleStatusBadge } from "@/components/finance/finance-ui";
import { Badge, Button, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";
import { RefundDialog, VoidDialog } from "./refund-dialogs";

export function SaleDetailView({ id }: { id: string }) {
  const can = useCan();
  const sale = useQuery({
    queryKey: ["sales", id],
    queryFn: () => api<SaleDetail>(`/sales/${id}`),
    refetchInterval: (q) => ([q.state.data?.fiscal, ...(q.state.data?.refunds.map((r) => r.fiscal) ?? [])].some(fiscalInProgress) ? 3_000 : false),
  });
  const [dialog, setDialog] = useState<"refund" | "void" | null>(null);
  if (sale.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!sale.data) return <EmptyState title="Sale not found" body={(sale.error as ApiError | null)?.message} />;
  const s = sale.data;
  const refundable = s.status === "completed" || s.status === "partially_refunded";
  const voidable = s.status === "completed" && s.businessDate === businessToday();

  return (
    <>
      <Link href="/sales" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Sales
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <span className="font-mono">{s.number}</span> <SaleStatusBadge status={s.status} />
          </span>
        }
        subtitle={`${formatDateTime(s.at)}${s.cashier ? ` · ${s.cashier.fullName}` : ""}`}
        actions={
          <div className="flex gap-2">
            <ButtonLink href={`/receipt/${s.id}`} target="_blank" variant="secondary">
              <Printer /> Receipt
            </ButtonLink>
            {can("sales.refund") && refundable && (
              <Button variant="secondary" onClick={() => setDialog("refund")}>
                <Undo2 /> Refund
              </Button>
            )}
            {can("sales.void") && voidable && (
              <Button variant="danger" onClick={() => setDialog("void")}>
                <Ban /> Void
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-6">
          <Table>
            <THead>
              <tr>
                <Th>Item</Th>
                <Th className="text-right">Qty</Th>
                <Th className="text-right">Price</Th>
                <Th className="text-right">Discount</Th>
                <Th className="text-right">VAT</Th>
                <Th className="text-right">Total</Th>
              </tr>
            </THead>
            <TBody>
              {s.lines.map((l) => (
                <Tr key={l.id}>
                  <Td>
                    {l.kind === "product" && l.productId ? (
                      <Link href={`/inventory/products/${l.productId}`} className="font-medium hover:underline">
                        {l.description}
                      </Link>
                    ) : (
                      <span className="font-medium">{l.description}</span>
                    )}
                    {l.passes.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {l.passes.map((p) => (
                          <Badge key={p.id} tone={p.status === "void" ? "danger" : p.status === "valid" ? "success" : "neutral"}>
                            <span className="font-mono">{p.code}</span> · {p.status}
                          </Badge>
                        ))}
                      </div>
                    )}
                    {l.refundedQuantity > 0 && <p className="text-xs text-danger">{l.refundedQuantity} refunded</p>}
                  </Td>
                  <Td className="tabular text-right">{l.quantity}</Td>
                  <Td className="tabular text-right">{money(l.unitPrice)}</Td>
                  <Td className="tabular text-right">{l.discount ? `−${money(l.discount)}` : "—"}</Td>
                  <Td className="tabular text-right text-hint">{money(l.tax)}</Td>
                  <Td className="tabular text-right font-medium">{money(l.total)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>

          {s.refunds.map((r) => (
            <Card key={r.id}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{r.number}</span>
                    <Badge tone="danger">{r.kind === "void" ? "Void" : "Refund"}</Badge>
                  </span>
                }
                description={`${formatDateTime(r.at)} · ${r.by?.fullName ?? ""}${r.approvedBy ? ` · approved by ${r.approvedBy.fullName}` : ""}`}
                aside={<span className="tabular text-lg font-bold text-danger">−{money(r.total)}</span>}
              />
              <p className="mb-2 text-sm">“{r.reason}”</p>
              <ul className="text-sm text-hint">
                {r.lines.map((l) => (
                  <li key={l.saleLineId}>
                    {l.quantity} × {l.description} · {money(l.total)}
                    {l.restocked ? " · back in stock" : ""}
                  </li>
                ))}
              </ul>
              {r.payments.length > 0 && <p className="mt-2 text-sm">Paid back: {r.payments.map((p) => `${PAYMENT_METHODS[p.method]} ${money(p.amount)}`).join(", ")}</p>}
              {r.fiscal && (
                <div className="mt-2 flex items-center gap-2 text-sm text-hint">
                  {r.kind === "void" ? "Fiscal cancellation" : "Fiscal credit note"} <FiscalBadge state={r.fiscal.state} test={r.fiscal.test} />
                </div>
              )}
            </Card>
          ))}
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <dl className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-hint">Subtotal</dt>
                <dd className="tabular">{money(s.subtotal)}</dd>
              </div>
              {s.discount > 0 && (
                <div className="flex justify-between">
                  <dt className="text-hint">Discount</dt>
                  <dd className="tabular">−{money(s.discount)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-hint">VAT</dt>
                <dd className="tabular">{money(s.tax)}</dd>
              </div>
              <div className="flex justify-between border-t border-separator pt-2 text-base font-bold">
                <dt>Total</dt>
                <dd className="tabular">{money(s.total)}</dd>
              </div>
              {s.refunded > 0 && (
                <div className="flex justify-between text-danger">
                  <dt>Refunded</dt>
                  <dd className="tabular">−{money(s.refunded)}</dd>
                </div>
              )}
            </dl>
            {s.discountReason && <p className="mt-3 text-sm text-hint">Discount reason: {s.discountReason}</p>}
          </Card>
          <Card>
            <CardHeader title="Payment" />
            <ul className="flex flex-col gap-2 text-sm">
              {s.payments.map((p, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {PAYMENT_METHODS[p.method]}
                    {p.reference && <span className="ml-1 font-mono text-xs text-hint">{p.reference}</span>}
                  </span>
                  <span className="tabular font-medium">{money(p.amount)}</span>
                </li>
              ))}
              {s.change !== null && s.change > 0 && (
                <li className="flex justify-between text-hint">
                  <span>Change given</span>
                  <span className="tabular">{money(s.change)}</span>
                </li>
              )}
            </ul>
          </Card>
          <Card>
            <dl className="flex flex-col gap-3 text-sm">
              <div>
                <dt className="text-hint">Member</dt>
                <dd className="font-medium">{s.customer ? <Link href={`/members/${s.customer.id}`} className="hover:underline">{`${s.customer.fullName} · ${s.customer.memberNumber}`}</Link> : "Walk-in"}</dd>
              </div>
              <div>
                <dt className="text-hint">Fiscal receipt</dt>
                <dd>
                  {s.fiscal ? <FiscalBadge state={s.fiscal.state} test={s.fiscal.test} /> : <Badge>Not sent</Badge>}
                  {s.fiscal?.irn && <p className="mt-1 font-mono text-xs break-all text-hint">IRN {s.fiscal.irn}</p>}
                  {s.fiscal?.rrn && <p className="font-mono text-xs break-all text-hint">RRN {s.fiscal.rrn}</p>}
                </dd>
              </div>
              {s.note && (
                <div>
                  <dt className="text-hint">Note</dt>
                  <dd>{s.note}</dd>
                </div>
              )}
            </dl>
          </Card>
        </div>
      </div>

      {dialog === "refund" && <RefundDialog sale={s} onClose={() => setDialog(null)} />}
      {dialog === "void" && <VoidDialog sale={s} onClose={() => setDialog(null)} />}
    </>
  );
}
