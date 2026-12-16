"use client";

import { useQuery } from "@tanstack/react-query";
import type { VatReport } from "@gym/shared";
import { Alert, Card, CardHeader, PageHeader, Skeleton, StatCard, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { money } from "@/lib/money";
import { PrintHeading, RangeBar, rangeQuery, ReportActions, useRange } from "../range";

export function VatView() {
  const { range } = useRange();
  const report = useQuery({
    queryKey: ["analytics", "vat", range.from, range.to],
    queryFn: () => api<VatReport>(`/analytics/vat?${rangeQuery(range)}`),
    placeholderData: (prev) => prev,
  });
  const r = report.data;

  return (
    <>
      <PageHeader title="VAT" subtitle="Output VAT on sales, minus VAT returned on refunds, by rate." />
      <RangeBar>
        <ReportActions report="vat" />
      </RangeBar>
      <div className="print-area w-full">
        <PrintHeading title="VAT report" />
        {report.error && <Alert tone="danger">{(report.error as ApiError).message}</Alert>}
        {!r ? (
          <Skeleton className="h-72 rounded-2xl" />
        ) : (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard label="Taxable amount" value={money(r.totals.net)} hint="Sales excluding VAT" />
              <StatCard label="Output VAT" value={money(r.totals.tax)} />
              <StatCard label="Total including VAT" value={money(r.totals.total)} />
            </div>
            <Card>
              <CardHeader title="By rate" description="Each sale line keeps the VAT rate it was sold at." />
              {!r.byRate.length ? (
                <p className="text-sm text-hint">No sales in this range.</p>
              ) : (
                <Table className="border-0 shadow-none">
                  <THead>
                    <tr>
                      <Th>Rate</Th>
                      <Th className="text-right">Taxable</Th>
                      <Th className="text-right">VAT</Th>
                      <Th className="text-right">Total</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {r.byRate.map((row) => (
                      <Tr key={row.rateBp}>
                        <Td>{row.rateBp === 0 ? "Exempt / 0%" : `${row.rateBp / 100}%`}</Td>
                        <Td className="tabular text-right">{money(row.net)}</Td>
                        <Td className="tabular text-right font-medium">{money(row.tax)}</Td>
                        <Td className="tabular text-right">{money(row.total)}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              )}
            </Card>
            <p className="text-sm text-hint">
              These figures come from the gym&apos;s own records. Until fiscal receipts are connected, check them against your fiscal device before filing.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
