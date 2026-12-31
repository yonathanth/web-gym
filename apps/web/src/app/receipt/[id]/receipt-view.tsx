"use client";

import { useQuery } from "@tanstack/react-query";
import { PAYMENT_METHODS, type SaleDetail } from "@gym/shared";
import { Printer } from "lucide-react";
import { fiscalInProgress } from "@/components/finance/fiscal-ui";
import { Button } from "@/components/ui";
import { EmptyState, Skeleton } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { useAppSettings } from "@/lib/app-settings";
import { formatDate, formatDateTime } from "@/lib/format";
import { plainMoney } from "@/lib/money";

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between text-base font-bold" : "flex justify-between"}>
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

export function ReceiptView({ id, businessName }: { id: string; businessName: string }) {
  const sale = useQuery({
    queryKey: ["sales", id],
    queryFn: () => api<SaleDetail>(`/sales/${id}`),
    refetchInterval: (q) => (fiscalInProgress(q.state.data?.fiscal) ? 3_000 : false),
  });
  const settings = useAppSettings().data;
  const biz = settings?.business;
  if (sale.isLoading) return <Skeleton className="mx-auto mt-10 h-96 w-80 rounded-2xl" />;
  if (!sale.data) return <EmptyState title="Receipt not found" body={(sale.error as ApiError | null)?.message} />;
  const s = sale.data;
  const fiscal = s.fiscal?.state === "issued" ? s.fiscal : null;
  const excise = s.lines.reduce((a, l) => a + l.excise, 0);
  const promotion = s.promotion?.discount ?? 0;
  const passes = s.lines.flatMap((l) => l.passes);

  return (
    <main className="flex min-h-screen flex-col items-center gap-4 bg-neutral-100 py-8 print:bg-white print:py-0">
      {fiscalInProgress(s.fiscal) && <p className="text-sm text-hint print:hidden">Waiting for the {s.fiscal?.rrnPending ? "RRN" : "fiscal number"}. You can print now or wait a moment.</p>}
      <Button onClick={() => window.print()} className="print:hidden">
        <Printer /> Print
      </Button>
      <article className="print-area w-[80mm] bg-white p-4 font-mono text-[12px] leading-relaxed text-black shadow-card print:shadow-none">
        <header className="mb-3 text-center">
          <p className="text-base font-bold">{biz?.name ?? businessName}</p>
          {biz?.legalName && <p>{biz.legalName}</p>}
          {biz?.address && <p>{biz.address}</p>}
          {biz?.phone && <p>Tel {biz.phone}</p>}
          {settings?.receipt.showTin && biz?.tin && <p>TIN {biz.tin}</p>}
          {settings?.receipt.showTin && biz?.vatNumber && <p>VAT reg. {biz.vatNumber}</p>}
          <p>Receipt {s.number}</p>
          <p>{formatDateTime(s.at)}</p>
          {s.cashier && <p>Served by {s.cashier.fullName}</p>}
          {s.company && (
            <>
              <p>Buyer {s.company.name}</p>
              <p>Buyer TIN {s.company.tin}</p>
            </>
          )}
          {s.customer && (
            <p>
              Member {s.customer.fullName} ({s.customer.memberNumber})
            </p>
          )}
        </header>
        <div className="border-y border-dashed border-black py-2">
          {s.lines.map((l) => (
            <div key={l.id} className="mb-1">
              <p>{l.description}</p>
              <div className="flex justify-between pl-2">
                <span>
                  {l.quantity} x {plainMoney(l.unitPrice)}
                </span>
                <span className="tabular">{plainMoney(l.quantity * l.unitPrice)}</span>
              </div>
              {l.discount > 0 && <Row label="  Discount" value={`-${plainMoney(l.discount)}`} />}
            </div>
          ))}
        </div>
        <div className="py-2">
          <Row label="Subtotal" value={plainMoney(s.subtotal)} />
          {s.promotion && <Row label={s.promotion.name} value={`-${plainMoney(promotion)}`} />}
          {s.discount > promotion && <Row label="Discount" value={`-${plainMoney(s.discount - promotion)}`} />}
          {excise > 0 && <Row label="Excise (included)" value={plainMoney(excise)} />}
          <Row label="VAT" value={plainMoney(s.tax)} />
          <Row label="TOTAL ETB" value={plainMoney(s.total)} strong />
        </div>
        <div className="border-t border-dashed border-black py-2">
          {s.credit && <Row label="On credit, due" value={formatDate(s.dueDate)} />}
          {s.payments.map((p, i) => (
            <Row key={i} label={`${PAYMENT_METHODS[p.method]}${p.reference ? ` ${p.reference}` : ""}`} value={plainMoney(p.amount)} />
          ))}
          {s.cashTendered !== null && s.change !== null && s.change > 0 && <Row label="Cash received" value={plainMoney(s.cashTendered)} />}
          {s.change !== null && s.change > 0 && <Row label="Change" value={plainMoney(s.change)} />}
        </div>
        {(s.receipts.length > 0 || s.debitNotes.length > 0 || s.refunds.length > 0 || s.withholding) && (
          <div className="border-t border-dashed border-black py-2">
            {s.debitNotes.map((d) => (
              <Row key={d.id} label={`Charged later ${d.number}`} value={plainMoney(d.total)} />
            ))}
            {s.receipts.map((r) => (
              <Row key={r.id} label={`Paid ${r.number}`} value={plainMoney(r.total)} />
            ))}
            {s.refunds.map((r) => (
              <Row key={r.id} label={`${r.kind === "void" ? "Voided" : "Refunded"} ${r.number}`} value={`-${plainMoney(r.total)}`} />
            ))}
            {s.withholding && <Row label={`Tax withheld ${s.withholding.rateBp / 100}%`} value={plainMoney(s.withholding.amount)} />}
          </div>
        )}
        {s.credit && (
          <div className="border-t border-dashed border-black py-2">
            <Row label="STILL OWED" value={plainMoney(s.balance.outstanding)} strong />
          </div>
        )}
        {passes.length > 0 && settings?.features.checkIn && (
          <div className="border-t border-dashed border-black py-2 text-center">
            <p className="font-bold">Day pass codes</p>
            {passes.map((p) => (
              <p key={p.id} className="text-base font-bold tracking-widest">
                {p.code}
              </p>
            ))}
          </div>
        )}
        {s.status !== "completed" && <p className="border-t border-dashed border-black py-2 text-center font-bold uppercase">{s.status === "voided" ? "Voided" : "Refunds recorded"}</p>}
        {fiscal && (
          <div className="flex flex-col items-center border-t border-dashed border-black py-2 text-center">
            {fiscal.manual && <p className="font-bold">Tax invoice no. {fiscal.invoiceNumber}</p>}
            {fiscal.irn && <p className="break-all">IRN {fiscal.irn}</p>}
            {fiscal.rrn && <p className="break-all">RRN {fiscal.rrn}</p>}
            {fiscal.rrnPending && <p>RRN pending</p>}
            {fiscal.qrDataUrl && <img src={fiscal.qrDataUrl} alt="Fiscal QR code" className="mt-1 size-32" />}
          </div>
        )}
        <footer className="border-t border-dashed border-black pt-2 text-center">
          {fiscal?.test && <p className="font-bold">TEST ONLY</p>}
          {(!fiscal || fiscal.test || fiscal.manual) && <p className="font-bold">NOT A FISCAL RECEIPT</p>}
          {!s.fiscal?.manual && (s.fiscal?.state === "pending" || s.fiscal?.state === "sending") && <p>Fiscal number pending</p>}
          {settings?.receipt.footer && <p className="whitespace-pre-line">{settings.receipt.footer}</p>}
        </footer>
      </article>
    </main>
  );
}
