"use client";

import { useQuery } from "@tanstack/react-query";
import { daysBetween, GROUP_BY, PAYMENT_METHODS, type GroupBy, type PaymentMethod, type SalesReport } from "@gym/shared";
import { useState } from "react";
import { BarChart, HBarList } from "@/components/charts/bar-chart";
import { Alert, Card, CardHeader, Chip, PageHeader, Skeleton, StatCard, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { compactBirr, money, percent } from "@/lib/money";
import { PrintHeading, RangeBar, rangeLabel, rangeQuery, ReportActions, useRange } from "./range";

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

export function periodLabel(period: string, groupBy: GroupBy) {
  const d = new Date(`${period}T00:00:00Z`);
  return groupBy === "month" ? MONTH.format(d) : SHORT.format(d);
}

export function OverviewView() {
  const { range } = useRange();
  const span = daysBetween(range.from, range.to);
  const auto: GroupBy = span <= 62 ? "day" : span <= 200 ? "week" : "month";
  const [chosen, setChosen] = useState<GroupBy | null>(null);
  const groupBy = chosen ?? auto;
  const report = useQuery({
    queryKey: ["analytics", "sales", range.from, range.to, groupBy],
    queryFn: () => api<SalesReport>(`/analytics/sales?${rangeQuery(range)}&groupBy=${groupBy}`),
    placeholderData: (prev) => prev,
  });
  const r = report.data;
  const t = r?.totals;
  const past = r?.past.count ? r.past : null;

  return (
    <>
      <PageHeader title="Analytics" subtitle="Sales after refunds, by business day. Totals match the payment ledger." />
      <RangeBar>
        <ReportActions report="categories" />
      </RangeBar>
      <div className="print-area w-full">
        <PrintHeading title="Sales overview" />
        {report.error && <Alert tone="danger">{(report.error as ApiError).message}</Alert>}
        {!r || !t ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : (
          <div className="flex flex-col gap-6">
            <div className={past ? "grid grid-cols-2 gap-4 lg:grid-cols-4" : "grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6"}>
              {past && (
                <>
                  <StatCard label="Total income" value={money(t.net + past.total)} hint="Net sales plus past payments" />
                  <StatCard label="Past payments" value={money(past.total)} hint={`${past.count} from before this system · VAT not included in the VAT figure`} />
                </>
              )}
              <StatCard label="Net sales" value={money(t.net)} hint={`${t.saleCount} sales · ${money(t.refunds)} refunded`} />
              <StatCard label="Excluding VAT" value={money(t.netExTax)} />
              <StatCard label="VAT" value={money(t.tax)} />
              <StatCard label="Gross profit" value={money(t.grossProfit)} hint={t.netExTax ? `${percent(t.grossProfit / t.netExTax)} margin · products only have cost` : undefined} />
              <StatCard label="Discounts" value={money(t.discount)} />
              <StatCard label="Expenses" value={money(r.expenses)} hint={`Profit after expenses ${money(t.grossProfit - r.expenses)}`} />
            </div>

            <Card>
              <CardHeader
                title={past ? "Income" : "Net sales"}
                description={past ? `${rangeLabel(range)} · net sales plus past payments` : rangeLabel(range)}
                aside={
                  <div className="flex gap-1.5 print:hidden">
                    {(Object.keys(GROUP_BY) as GroupBy[]).map((g) => (
                      <Chip key={g} selected={groupBy === g} onClick={() => setChosen(g)}>
                        {GROUP_BY[g]}
                      </Chip>
                    ))}
                  </div>
                }
              />
              <BarChart
                label={`${past ? "Income" : "Net sales"} by ${groupBy}`}
                data={r.series.map((p) => ({ key: p.period, label: periodLabel(p.period, groupBy), value: p.net + p.past }))}
                format={money}
                formatAxis={compactBirr}
                renderTooltip={(d) => {
                  const p = r.series.find((s) => s.period === d.key)!;
                  return (
                    <>
                      <p className="text-hint">{groupBy === "week" ? `Week of ${d.label}` : d.label}</p>
                      <p className="tabular font-semibold">{money(p.net + p.past)}</p>
                      <p className="tabular text-xs text-hint">
                        {p.saleCount} sales{p.refunds ? ` · ${money(p.refunds)} refunded` : ""}
                        {p.past ? ` · ${money(p.past)} past payments` : ""}
                      </p>
                    </>
                  );
                }}
              />
              <details className="mt-3 text-sm print:hidden">
                <summary className="cursor-pointer text-hint hover:text-text">Show as table</summary>
                <Table className="mt-3 border-0 shadow-none">
                  <THead>
                    <tr>
                      <Th>{GROUP_BY[groupBy]}</Th>
                      <Th className="text-right">Sales</Th>
                      <Th className="text-right">Refunds</Th>
                      <Th className="text-right">Net</Th>
                      <Th className="text-right">VAT</Th>
                      {past && <Th className="text-right">Past payments</Th>}
                    </tr>
                  </THead>
                  <TBody>
                    {r.series.map((p) => (
                      <Tr key={p.period}>
                        <Td>{periodLabel(p.period, groupBy)}</Td>
                        <Td className="tabular text-right">{money(p.sales)}</Td>
                        <Td className="tabular text-right">{money(p.refunds)}</Td>
                        <Td className="tabular text-right font-medium">{money(p.net)}</Td>
                        <Td className="tabular text-right">{money(p.tax)}</Td>
                        {past && <Td className="tabular text-right">{p.past ? money(p.past) : "—"}</Td>}
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </details>
            </Card>

            {past && (
              <Card>
                <CardHeader title="Past payments by service" description="Imported from the old records. The figures below are sales made in this system." />
                <HBarList format={money} rows={past.byService.map((s) => ({ key: s.service, label: s.service || "Not stated", value: s.total, hint: `${s.count}` }))} />
              </Card>
            )}

            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader title="By category" description="Including VAT, after refunds." />
                <HBarList
                  format={money}
                  rows={r.byCategory.map((c) => ({ key: c.key, label: c.label, value: c.total, hint: c.kind === "product" ? `${c.quantity} sold` : `${c.quantity}` }))}
                />
              </Card>
              <Card>
                <CardHeader title="By payment method" description="Money in minus money refunded." />
                <HBarList
                  format={money}
                  rows={(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).filter((m) => r.byMethod[m]).map((m) => ({ key: m, label: PAYMENT_METHODS[m], value: r.byMethod[m] }))}
                />
              </Card>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader title="By staff" description="Sales they rang up, minus refunds they gave." aside={<div className="print:hidden"><ReportActions report="staff" print={false} /></div>} />
                {!r.byStaff.length ? (
                  <p className="text-sm text-hint">No sales in this range.</p>
                ) : (
                  <Table className="border-0 shadow-none">
                    <THead>
                      <tr>
                        <Th>Staff</Th>
                        <Th className="text-right">Sales</Th>
                        <Th className="text-right">Refunds</Th>
                        <Th className="text-right">Net</Th>
                      </tr>
                    </THead>
                    <TBody>
                      {r.byStaff.map((s) => (
                        <Tr key={s.user.id}>
                          <Td>{s.user.fullName}</Td>
                          <Td className="tabular text-right">{s.saleCount}</Td>
                          <Td className="tabular text-right">{s.refunds ? money(s.refunds) : "—"}</Td>
                          <Td className="tabular text-right font-medium">{money(s.net)}</Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                )}
              </Card>
              <Card>
                <CardHeader title="Top products" description="By sales excluding VAT. Margin uses average cost." />
                {!r.topProducts.length ? (
                  <p className="text-sm text-hint">No products sold in this range.</p>
                ) : (
                  <Table className="border-0 shadow-none">
                    <THead>
                      <tr>
                        <Th>Product</Th>
                        <Th className="text-right">Qty</Th>
                        <Th className="text-right">Sales</Th>
                        <Th className="text-right">Margin</Th>
                      </tr>
                    </THead>
                    <TBody>
                      {r.topProducts.map((p) => (
                        <Tr key={p.id}>
                          <Td>
                            <span className="font-medium">{p.name}</span>
                            <span className="block font-mono text-xs text-hint">{p.sku}</span>
                          </Td>
                          <Td className="tabular text-right">{p.quantity}</Td>
                          <Td className="tabular text-right">{money(p.net)}</Td>
                          <Td className="tabular text-right">
                            {money(p.margin)}
                            {p.net > 0 && <span className="block text-xs text-hint">{percent(p.margin / p.net)}</span>}
                          </Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                )}
              </Card>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

