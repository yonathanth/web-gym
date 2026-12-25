"use client";

import { useQuery } from "@tanstack/react-query";
import { PAYMENT_METHODS, type DrawerReport, type PaymentMethod } from "@gym/shared";
import { Printer } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import { EmptyState, Skeleton } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { useAppSettings } from "@/lib/app-settings";
import { formatDate, formatDateTime } from "@/lib/format";
import { plainMoney } from "@/lib/money";

function Row({ label, value, strong }: { label: string; value: string | number; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between gap-2 font-bold" : "flex justify-between gap-2"}>
      <span>{label}</span>
      <span className="tabular text-right">{typeof value === "number" ? plainMoney(value) : value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-dashed border-black py-2">
      <p className="font-bold uppercase">{title}</p>
      {children}
    </section>
  );
}

export function DrawerReportView({ id, businessName }: { id: string; businessName: string }) {
  const report = useQuery({ queryKey: ["drawers", id, "report"], queryFn: () => api<DrawerReport>(`/drawers/${id}/report`), staleTime: 0 });
  const biz = useAppSettings().data?.business;
  if (report.isLoading) return <Skeleton className="mx-auto mt-10 h-96 w-80 rounded-2xl" />;
  if (!report.data) return <EmptyState title="Report not available" body={(report.error as ApiError | null)?.message} />;
  const { drawer: d, ...r } = report.data;

  return (
    <main className="flex min-h-screen flex-col items-center gap-4 bg-neutral-100 py-8 print:bg-white print:py-0">
      <Button onClick={() => window.print()} className="print:hidden">
        <Printer /> Print
      </Button>
      <article className="print-area w-[80mm] bg-white p-4 font-mono text-[12px] leading-relaxed text-black shadow-card print:shadow-none">
        <header className="mb-2 text-center">
          <p className="text-base font-bold">{biz?.name ?? businessName}</p>
          {biz?.tin && <p>TIN {biz.tin}</p>}
          <p className="text-base font-bold">{r.kind} REPORT</p>
          <p>{r.kind === "X" ? "Drawer still open" : "Drawer closed"}</p>
        </header>
        <Section title={`Drawer ${d.number}`}>
          <Row label="Cashier" value={d.user.fullName} />
          <Row label="Business day" value={formatDate(d.businessDate)} />
          <Row label="Opened" value={formatDateTime(d.openedAt)} />
          {d.closedAt && <Row label="Closed" value={formatDateTime(d.closedAt)} />}
          {r.firstSale && <Row label="First sale" value={formatDateTime(r.firstSale)} />}
          {r.lastSale && <Row label="Last sale" value={formatDateTime(r.lastSale)} />}
        </Section>
        <Section title="Sales">
          <Row label={`Sales (${r.sales.count})`} value={r.sales.total} />
          {r.debitNotes.count > 0 && <Row label={`Debit notes (${r.debitNotes.count})`} value={r.debitNotes.total} />}
          <Row label={`Refunds (${r.refunds.count})`} value={-r.refunds.total} />
          <Row label={`Voids (${r.voids.count})`} value={-r.voids.total} />
          <Row label="NET SALES" value={r.net} strong />
          <Row label="VAT in net sales" value={r.netTax} />
          <Row label="Discounts given" value={r.sales.discount} />
        </Section>
        {r.vat.length > 0 && (
          <Section title="VAT">
            {r.vat.map((v) => (
              <div key={v.rateBp}>
                <Row label={`${v.rateBp / 100}% before VAT`} value={v.net} />
                <Row label={`${v.rateBp / 100}% VAT`} value={v.tax} />
              </div>
            ))}
          </Section>
        )}
        {(r.creditSales.count > 0 || r.creditCollected.count > 0) && (
          <Section title="Credit">
            <Row label={`Sold on credit (${r.creditSales.count})`} value={r.creditSales.total} />
            <Row label={`Collected (${r.creditCollected.count})`} value={r.creditCollected.total} />
          </Section>
        )}
        <Section title="Taken by method">
          {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
            <Row key={m} label={PAYMENT_METHODS[m]} value={r.byMethod[m]} />
          ))}
        </Section>
        <Section title="Cash">
          <Row label="Starting float" value={d.openingFloat} />
          <Row label="Cash taken" value={d.cashSales} />
          <Row label="Cash refunds" value={d.cashRefunds} />
          <Row label="Put in" value={d.payIns} />
          <Row label="Taken out" value={-d.payOuts} />
          <Row label="Expenses" value={-d.cashExpenses} />
          {d.expected !== null && <Row label="EXPECTED" value={d.expected} strong />}
          {d.counted !== null && <Row label="Counted" value={d.counted} />}
          {d.variance !== null && <Row label={d.variance === 0 ? "Balanced" : d.variance > 0 ? "Over" : "Short"} value={d.variance} strong />}
        </Section>
        <footer className="border-t border-dashed border-black pt-2 text-center">
          <p>Printed {formatDateTime(new Date().toISOString())}</p>
          <p>Internal report, not a fiscal receipt</p>
        </footer>
      </article>
    </main>
  );
}
