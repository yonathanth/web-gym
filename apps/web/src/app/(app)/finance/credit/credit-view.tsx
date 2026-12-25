"use client";

import { useQuery } from "@tanstack/react-query";
import type { CreditSaleEntry } from "@gym/shared";
import { HandCoins } from "lucide-react";
import Link from "next/link";
import { Alert, Badge, EmptyState, PageHeader, Skeleton, StatCard, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/money";

export function CreditView() {
  const sales = useQuery({ queryKey: ["sales", "credit"], queryFn: () => api<CreditSaleEntry[]>("/sales/credit") });
  const rows = sales.data ?? [];
  const overdue = rows.filter((s) => s.overdue);
  const sum = (list: CreditSaleEntry[]) => list.reduce((a, s) => a + s.outstanding, 0);

  return (
    <>
      <PageHeader title="Owed to us" subtitle="Credit sales that are not fully paid. Open a sale to record a payment." />
      {sales.error ? (
        <Alert tone="danger">{(sales.error as ApiError).message}</Alert>
      ) : sales.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<HandCoins />} title="Nobody owes anything" />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:max-w-2xl">
            <StatCard label="Owed" value={money(sum(rows))} hint={`${rows.length} sale${rows.length === 1 ? "" : "s"}`} />
            <StatCard label="Overdue" value={money(sum(overdue))} hint={`${overdue.length} sale${overdue.length === 1 ? "" : "s"}`} />
          </div>
          <Table>
            <THead>
              <tr>
                <Th>Sale</Th>
                <Th>Customer</Th>
                <Th>Sold</Th>
                <Th>Due</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Still owed</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((s) => (
                <Tr key={s.id}>
                  <Td>
                    <Link href={`/sales/${s.id}`} className="font-mono font-medium hover:underline">
                      {s.number}
                    </Link>
                  </Td>
                  <Td>
                    {s.customer}
                    {s.phone && <p className="text-xs text-hint">{s.phone}</p>}
                  </Td>
                  <Td className="whitespace-nowrap text-hint">{formatDate(s.date)}</Td>
                  <Td className="whitespace-nowrap">
                    {formatDate(s.dueDate)} {s.overdue && <Badge tone="danger">Overdue</Badge>}
                  </Td>
                  <Td className="tabular text-right">{money(s.total)}</Td>
                  <Td className="tabular text-right font-semibold">{money(s.outstanding)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </>
      )}
    </>
  );
}
