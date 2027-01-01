"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PastInvoiceList } from "@gym/shared";
import { FileClock } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { Alert, ButtonLink, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Input } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

export function PastInvoicesView() {
  const can = useCan();
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const list = useQuery({ queryKey: ["past-invoices", term], queryFn: () => api<PastInvoiceList>(`/past-invoices?search=${encodeURIComponent(term)}`), placeholderData: keepPreviousData });
  const d = list.data;
  return (
    <>
      <PageHeader
        title="Past payments"
        subtitle="Payments from before this system. They count as income in the dashboard and Analytics, but not in VAT, cash drawers or day closing."
        actions={can("settings.manage") && <ButtonLink href="/members/import" variant="secondary">Import from Excel</ButtonLink>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Invoice number, name or phone" className="max-w-sm" />
        {d && <p className="text-sm text-hint">{`${d.count} ${d.count === 1 ? "payment" : "payments"}, ${money(d.total)}`}</p>}
      </div>
      {list.error ? (
        <Alert tone="danger">{(list.error as ApiError).message}</Alert>
      ) : !d ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : !d.entries.length ? (
        <EmptyState icon={<FileClock />} title={term ? "No payments match" : "No past payments yet"} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Invoice</Th>
                <Th>Date</Th>
                <Th>Member</Th>
                <Th>For</Th>
                <Th className="text-right">Amount</Th>
              </tr>
            </THead>
            <TBody>
              {d.entries.map((i) => (
                <Tr key={i.id}>
                  <Td className="font-mono">{i.number ?? "—"}</Td>
                  <Td>{formatDate(i.date)}</Td>
                  <Td>
                    <Link href={`/members/${i.member.id}`} className="hover:underline">{i.member.fullName}</Link>
                  </Td>
                  <Td>{i.service || "—"}</Td>
                  <Td className="tabular text-right">{i.amount === null ? "—" : money(i.amount)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          {d.count > d.entries.length && <p className="mt-3 text-sm text-hint">Showing the newest {d.entries.length}. Search to find older ones.</p>}
        </>
      )}
    </>
  );
}
