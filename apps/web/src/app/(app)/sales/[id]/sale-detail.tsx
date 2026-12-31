"use client";

import { useQuery } from "@tanstack/react-query";
import { businessToday, PAYMENT_METHODS, type SaleDetail } from "@gym/shared";
import { ArrowLeft, Ban, FilePlus2, HandCoins, Printer, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FiscalBadge, fiscalInProgress, FiscalLine, InvoiceLink } from "@/components/finance/fiscal-ui";
import { SaleStatusBadge } from "@/components/finance/finance-ui";
import { Badge, Button, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";
import { RefundDialog, VoidDialog } from "./refund-dialogs";
import { DebitNoteDialog, TakePaymentDialog } from "./settlement-dialogs";

const methods = (payments: SaleDetail["payments"]) => payments.map((p) => `${PAYMENT_METHODS[p.method]} ${money(p.amount)}`).join(", ");

const fiscalOf = (s: SaleDetail) => [s.fiscal, s.withholding?.fiscal, ...[...s.refunds, ...s.debitNotes, ...s.receipts].map((x) => x.fiscal)];

export function SaleDetailView({ id }: { id: string }) {
  const can = useCan();
  const sale = useQuery({
    queryKey: ["sales", id],
    queryFn: () => api<SaleDetail>(`/sales/${id}`),
    refetchInterval: (q) => (q.state.data && fiscalOf(q.state.data).some(fiscalInProgress) ? 3_000 : false),
  });
  const [dialog, setDialog] = useState<"refund" | "void" | "pay" | "debit" | null>(null);
  if (sale.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!sale.data) return <EmptyState title="Sale not found" body={(sale.error as ApiError | null)?.message} />;
  const s = sale.data;
  const refundable = s.status === "completed" || s.status === "partially_refunded";
  const voidable = s.status === "completed" && s.businessDate === businessToday() && !s.receipts.length && !s.debitNotes.length && !s.withholding;
  const owed = s.balance.outstanding;

  return (
    <>
      <Link href="/sales" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Sales
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <span className="font-mono">{s.number}</span> <SaleStatusBadge sale={s} />
          </span>
        }
        subtitle={`${formatDateTime(s.at)}${s.cashier ? ` · ${s.cashier.fullName}` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can("sales.credit") && s.credit && owed > 0 && (
              <Button variant="brand" onClick={() => setDialog("pay")}>
                <HandCoins /> Take payment
              </Button>
            )}
            <ButtonLink href={`/receipt/${s.id}`} target="_blank" variant="secondary">
              <Printer /> Receipt
            </ButtonLink>
            {can("sales.debit") && refundable && s.lines.some((l) => l.refundedQuantity === 0) && (
              <Button variant="secondary" onClick={() => setDialog("debit")}>
                <FilePlus2 /> Charge more
              </Button>
            )}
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
                    {l.charged.total > 0 && <p className="text-xs text-warning">{money(l.charged.total)} charged later</p>}
                    {l.excise > 0 && <p className="text-xs text-hint">Excise {money(l.excise)}</p>}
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

          {s.receipts.map((r) => (
            <Card key={r.id}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{r.number}</span>
                    <Badge tone="success">Payment</Badge>
                  </span>
                }
                description={`${formatDateTime(r.at)} · ${r.by?.fullName ?? ""}`}
                aside={<span className="tabular text-lg font-bold">{money(r.total)}</span>}
              />
              <p className="text-sm">{methods(r.payments)}</p>
              <FiscalLine label="Fiscal payment receipt" fiscal={r.fiscal} />
            </Card>
          ))}
          {s.withholding && (
            <Card>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{s.withholding.number}</span>
                    <Badge tone="info">Tax withheld</Badge>
                  </span>
                }
                description={`${formatDateTime(s.withholding.at)} · ${s.withholding.rateBp / 100}% of ${money(s.withholding.base)}`}
                aside={<span className="tabular text-lg font-bold">{money(s.withholding.amount)}</span>}
              />
              <FiscalLine label="Fiscal withholding receipt" fiscal={s.withholding.fiscal} />
            </Card>
          )}
          {s.debitNotes.map((d) => (
            <Card key={d.id}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{d.number}</span>
                    <Badge tone="warning">Debit note</Badge>
                  </span>
                }
                description={`${formatDateTime(d.at)} · ${d.by?.fullName ?? ""}`}
                aside={<span className="tabular text-lg font-bold">+{money(d.total)}</span>}
              />
              <p className="mb-2 text-sm">“{d.reason}”</p>
              <ul className="text-sm text-hint">
                {d.lines.map((l) => (
                  <li key={l.saleLineId}>
                    {l.quantity} × {l.description} · {money(l.total)}
                  </li>
                ))}
              </ul>
              {d.payments.length > 0 && <p className="mt-2 text-sm">Paid: {methods(d.payments)}</p>}
              <FiscalLine label="Fiscal debit note" fiscal={d.fiscal} />
            </Card>
          ))}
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
              {r.payments.length > 0 && <p className="mt-2 text-sm">Paid back: {methods(r.payments)}</p>}
              <FiscalLine label={r.kind === "void" ? "Fiscal cancellation" : "Fiscal credit note"} fiscal={r.fiscal} />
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
              {s.promotion && (
                <div className="flex justify-between">
                  <dt className="text-hint">{s.promotion.name}</dt>
                  <dd className="tabular">−{money(s.promotion.discount)}</dd>
                </div>
              )}
              {s.discount > (s.promotion?.discount ?? 0) && (
                <div className="flex justify-between">
                  <dt className="text-hint">Discount</dt>
                  <dd className="tabular">−{money(s.discount - (s.promotion?.discount ?? 0))}</dd>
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
              {s.debitNotes.length > 0 && (
                <div className="flex justify-between">
                  <dt>Charged later</dt>
                  <dd className="tabular">+{money(s.debitNotes.reduce((a, d) => a + d.total, 0))}</dd>
                </div>
              )}
              {s.balance.withheld > 0 && (
                <div className="flex justify-between">
                  <dt className="text-hint">Tax withheld</dt>
                  <dd className="tabular">{money(s.balance.withheld)}</dd>
                </div>
              )}
              {s.credit && (
                <>
                  <div className="flex justify-between">
                    <dt className="text-hint">Received</dt>
                    <dd className="tabular">{money(s.balance.received)}</dd>
                  </div>
                  <div className={owed > 0 ? "flex justify-between font-semibold text-warning" : "flex justify-between font-semibold"}>
                    <dt>Still owed</dt>
                    <dd className="tabular">{money(owed)}</dd>
                  </div>
                </>
              )}
            </dl>
            {s.discountReason && <p className="mt-3 text-sm text-hint">Discount reason: {s.discountReason}</p>}
          </Card>
          <Card>
            <CardHeader title="Payment" />
            {s.credit && <p className="text-sm">On credit, due {formatDate(s.dueDate)}</p>}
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
              {s.company && (
                <div>
                  <dt className="text-hint">Company</dt>
                  <dd className="font-medium">{s.company.name}</dd>
                  <dd className="font-mono text-xs text-hint">TIN {s.company.tin}</dd>
                </div>
              )}
              <div>
                <dt className="text-hint">Member</dt>
                <dd className="font-medium">{s.customer ? <Link href={`/members/${s.customer.id}`} className="hover:underline">{`${s.customer.fullName} · ${s.customer.memberNumber}`}</Link> : s.company ? "—" : "Walk-in"}</dd>
              </div>
              <div>
                <dt className="text-hint">{s.fiscal?.manual ? "SantimPay invoice" : "Fiscal receipt"}</dt>
                <dd>
                  {s.fiscal ? <FiscalBadge state={s.fiscal.state} test={s.fiscal.test} manual={s.fiscal.manual} /> : <Badge>Not sent</Badge>}
                  {s.fiscal?.manual && (
                    <div className="mt-1">
                      <InvoiceLink fiscal={s.fiscal} title={`Link ${s.number} to its invoice`} />
                    </div>
                  )}
                  {s.fiscal?.irn && <p className="mt-1 font-mono text-xs break-all text-hint">IRN {s.fiscal.irn}</p>}
                  {s.fiscal?.rrnPending && <p className="mt-1 text-xs text-warning">Waiting for the RRN</p>}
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
      {dialog === "pay" && <TakePaymentDialog sale={s} onClose={() => setDialog(null)} />}
      {dialog === "debit" && <DebitNoteDialog sale={s} onClose={() => setDialog(null)} />}
      {dialog === "void" && <VoidDialog sale={s} onClose={() => setDialog(null)} />}
    </>
  );
}
