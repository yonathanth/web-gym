"use client";

import { useQuery } from "@tanstack/react-query";
import type { CategoryRow, ProductRow } from "@gym/shared";
import { Alert, Card, CardHeader, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { money, percent } from "@/lib/money";
import { PrintHeading, RangeBar, rangeQuery, ReportActions, useRange } from "../range";

const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

export function ProductsView() {
  const { range } = useRange();
  const products = useQuery({
    queryKey: ["analytics", "products", range.from, range.to],
    queryFn: () => api<ProductRow[]>(`/analytics/products?${rangeQuery(range)}`),
    placeholderData: (prev) => prev,
  });
  const categories = useQuery({
    queryKey: ["analytics", "categories", range.from, range.to],
    queryFn: () => api<CategoryRow[]>(`/analytics/categories?${rangeQuery(range)}`),
    placeholderData: (prev) => prev,
  });
  const error = products.error ?? categories.error;

  return (
    <>
      <PageHeader title="Products and categories" subtitle="What sold, after refunds. Margin is sales excluding VAT minus average cost." />
      <RangeBar>
        <ReportActions report="products" />
      </RangeBar>
      <div className="print-area w-full">
        <PrintHeading title="Product sales report" />
        {error && <Alert tone="danger">{(error as ApiError).message}</Alert>}
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="By category" aside={<div className="print:hidden"><ReportActions report="categories" print={false} /></div>} />
            {!categories.data ? (
              <Skeleton className="h-40 rounded-xl" />
            ) : !categories.data.length ? (
              <p className="text-sm text-hint">Nothing sold in this range.</p>
            ) : (
              <Table className="border-0 shadow-none">
                <THead>
                  <tr>
                    <Th>Category</Th>
                    <Th className="text-right">Qty</Th>
                    <Th className="text-right">Excl. VAT</Th>
                    <Th className="text-right">VAT</Th>
                    <Th className="text-right">Total</Th>
                    <Th className="text-right">Cost</Th>
                  </tr>
                </THead>
                <TBody>
                  {categories.data.map((c) => (
                    <Tr key={c.key}>
                      <Td className="font-medium">{c.label}</Td>
                      <Td className="tabular text-right">{c.quantity}</Td>
                      <Td className="tabular text-right">{money(c.net)}</Td>
                      <Td className="tabular text-right">{money(c.tax)}</Td>
                      <Td className="tabular text-right font-medium">{money(c.total)}</Td>
                      <Td className="tabular text-right">{c.kind === "product" ? money(c.cost) : "—"}</Td>
                    </Tr>
                  ))}
                  <tr className="border-t-2 border-separator font-semibold">
                    <Td>Total</Td>
                    <Td />
                    <Td className="tabular text-right">{money(sum(categories.data, (c) => c.net))}</Td>
                    <Td className="tabular text-right">{money(sum(categories.data, (c) => c.tax))}</Td>
                    <Td className="tabular text-right">{money(sum(categories.data, (c) => c.total))}</Td>
                    <Td className="tabular text-right">{money(sum(categories.data, (c) => c.cost))}</Td>
                  </tr>
                </TBody>
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader title="Products" description="Sorted by sales excluding VAT." />
            {!products.data ? (
              <Skeleton className="h-72 rounded-xl" />
            ) : !products.data.length ? (
              <p className="text-sm text-hint">No products sold in this range.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table className="min-w-max border-0 shadow-none">
                  <THead>
                    <tr>
                      <Th>Product</Th>
                      <Th>Category</Th>
                      <Th className="text-right">Qty</Th>
                      <Th className="text-right">Excl. VAT</Th>
                      <Th className="text-right">Cost</Th>
                      <Th className="text-right">Margin</Th>
                      <Th className="text-right">Margin %</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {products.data.map((p) => (
                      <Tr key={p.id}>
                        <Td>
                          <span className="font-medium">{p.name}</span>
                          <span className="block font-mono text-xs text-hint">{p.sku}</span>
                        </Td>
                        <Td className="text-hint">{p.category ?? "—"}</Td>
                        <Td className="tabular text-right">{p.quantity}</Td>
                        <Td className="tabular text-right">{money(p.net)}</Td>
                        <Td className="tabular text-right">{money(p.cost)}</Td>
                        <Td className={p.margin < 0 ? "tabular text-right font-medium text-danger" : "tabular text-right font-medium"}>{money(p.margin)}</Td>
                        <Td className="tabular text-right text-hint">{p.net ? percent(p.margin / p.net) : "—"}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
