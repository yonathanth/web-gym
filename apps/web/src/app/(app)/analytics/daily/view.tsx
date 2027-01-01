"use client";

import { useQuery } from "@tanstack/react-query";
import { PAYMENT_METHODS, type DailyReport, type PaymentMethod } from "@gym/shared";
import { Lock } from "lucide-react";
import Link from "next/link";
import { Alert, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { plainMoney } from "@/lib/money";
import { useCan } from "@/lib/session";
import { PrintHeading, RangeBar, rangeQuery, ReportActions, useRange } from "../range";

const METHODS = Object.keys(PAYMENT_METHODS) as PaymentMethod[];

export function DailyView() {
  const can = useCan();
  const { range } = useRange();
  const report = useQuery({
    queryKey: ["analytics", "daily", range.from, range.to],
    queryFn: () => api<DailyReport>(`/analytics/daily?${rangeQuery(range)}`),
    placeholderData: (prev) => prev,
  });
  const r = report.data;
  const methods = r ? METHODS.filter((m) => r.totals.payments[m]) : [];
  const hasPast = !!r?.totals.past;
  const cols = (row: Omit<DailyReport["rows"][number], "date" | "closed">) => (
    <>
      <Td className="tabular text-right">{row.saleCount}</Td>
      <Td className="tabular text-right">{plainMoney(row.sales)}</Td>
      <Td className="tabular text-right">{row.refunds ? plainMoney(row.refunds) : "—"}</Td>
      <Td className="tabular text-right font-medium">{plainMoney(row.net)}</Td>
      <Td className="tabular text-right">{plainMoney(row.tax)}</Td>
      {methods.map((m) => (
        <Td key={m} className="tabular text-right">
          {row.payments[m] ? plainMoney(row.payments[m]) : "—"}
        </Td>
      ))}
      <Td className="tabular text-right">{row.expenses ? plainMoney(row.expenses) : "—"}</Td>
      {hasPast && <Td className="tabular text-right">{row.past ? plainMoney(row.past) : "—"}</Td>}
    </>
  );

  return (
    <>
      <PageHeader title="Daily sales" subtitle="One row per business day. Amounts in ETB, refunds on the day they were given." />
      <RangeBar>
        <ReportActions report="daily" />
      </RangeBar>
      <div className="print-area w-full">
        <PrintHeading title="Daily sales report" />
        {report.error && <Alert tone="danger">{(report.error as ApiError).message}</Alert>}
        {!r ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-max text-[13px]">
              <THead>
                <tr>
                  <Th>Date</Th>
                  <Th className="text-right">Sales</Th>
                  <Th className="text-right">Sales total</Th>
                  <Th className="text-right">Refunds</Th>
                  <Th className="text-right">Net</Th>
                  <Th className="text-right">VAT</Th>
                  {methods.map((m) => (
                    <Th key={m} className="text-right">
                      {PAYMENT_METHODS[m]}
                    </Th>
                  ))}
                  <Th className="text-right">Expenses</Th>
                  {hasPast && <Th className="text-right">Past payments</Th>}
                </tr>
              </THead>
              <TBody>
                {[...r.rows].reverse().map((row) => (
                  <Tr key={row.date} className={row.saleCount || row.refunds || row.expenses || row.past ? undefined : "text-hint"}>
                    <Td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {can("finance.view") ? (
                          <Link href={`/finance/days/${row.date}`} className="font-medium hover:underline">
                            {formatDate(row.date)}
                          </Link>
                        ) : (
                          formatDate(row.date)
                        )}
                        {row.closed && <Lock aria-label="Closed" className="size-3 text-hint" />}
                      </span>
                    </Td>
                    {cols(row)}
                  </Tr>
                ))}
                <tr className="border-t-2 border-separator bg-pill/50 font-semibold">
                  <Td>Total</Td>
                  {cols(r.totals)}
                </tr>
              </TBody>
            </Table>
          </div>
        )}
      </div>
    </>
  );
}
