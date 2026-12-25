"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { businessToday, PAYMENT_METHODS, type SalePage } from "@gym/shared";
import { Receipt, Search } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { SaleStatusBadge } from "@/components/finance/finance-ui";
import { Button, ButtonLink, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Field, Input } from "@/components/ui/field";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

export function SalesView() {
  const can = useCan();
  const all = can("sales.view_all");
  const today = businessToday();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());

  const sales = useInfiniteQuery({
    queryKey: ["sales", "list", { from, to, q }],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(q ? { search: q } : {}), ...(pageParam ? { cursor: pageParam } : {}) });
      return api<SalePage>(`/sales?${params}`);
    },
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = sales.data?.pages.flatMap((p) => p.entries) ?? [];
  const total = rows.reduce((a, s) => a + s.balance.charged, 0);

  return (
    <>
      <PageHeader title="Sales" subtitle={all ? "Every sale, with refunds and voids. Sales are never edited." : "Your sales from today. Ask a manager to look up older sales."} actions={can("sales.create") && <ButtonLink href="/pos">New sale</ButtonLink>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {all && (
          <>
            <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-44" />}</Field>
            <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-44" />}</Field>
          </>
        )}
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Sale number or customer name" className="pl-10" aria-label="Search sales" />
        </div>
        {rows.length > 0 && (
          <p className="pb-2.5 text-sm text-hint">
            Net of refunds <span className="tabular font-semibold text-text">{money(total)}</span>
          </p>
        )}
      </div>
      {sales.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<Receipt />} title={all ? "No sales in this period" : "No sales from you yet today"} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Sale</Th>
                <Th>Time</Th>
                <Th>Customer</Th>
                <Th>Cashier</Th>
                <Th>Paid with</Th>
                <Th className="text-right">Total</Th>
                <Th>Status</Th>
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
                  <Td className="text-hint">{formatDateTime(s.at)}</Td>
                  <Td>{s.company?.name ?? s.customer?.fullName ?? <span className="text-hint">Walk-in</span>}</Td>
                  <Td className="text-hint">{s.cashier?.fullName}</Td>
                  <Td className="text-hint">{s.methods.map((m) => PAYMENT_METHODS[m]).join(", ") || (s.credit ? "Credit" : "—")}</Td>
                  <Td className="tabular text-right font-medium">
                    {money(s.total)}
                    {s.balance.outstanding > 0 && <p className="text-xs font-normal text-warning">{money(s.balance.outstanding)} owed</p>}
                    {s.refunded > 0 && s.status !== "voided" && <p className="text-xs font-normal text-danger">−{money(s.refunded)} refunded</p>}
                  </Td>
                  <Td>
                    <SaleStatusBadge sale={s} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          {sales.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" onClick={() => void sales.fetchNextPage()} loading={sales.isFetchingNextPage}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
