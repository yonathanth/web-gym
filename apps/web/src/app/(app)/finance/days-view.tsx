"use client";

import { useQuery } from "@tanstack/react-query";
import { type DayListEntry } from "@gym/shared";
import { CalendarDays, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Badge, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";

export function DaysView() {
  const days = useQuery({ queryKey: ["finance", "days"], queryFn: () => api<DayListEntry[]>("/finance/days") });
  return (
    <>
      <PageHeader title="Business days" subtitle="Check each day's money, then close it. A closed day is locked: nothing more can be posted to it." />
      {days.isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : !days.data?.length ? (
        <EmptyState icon={<CalendarDays />} title="No days yet" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Date</Th>
              <Th className="text-right">Sales</Th>
              <Th className="text-right">Net sales</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </THead>
          <TBody>
            {days.data.map((d) => (
              <Tr key={d.date}>
                <Td>
                  <Link href={`/finance/days/${d.date}`} className="font-medium hover:underline">
                    {formatDate(d.date)}
                  </Link>
                </Td>
                <Td className="tabular text-right">{d.saleCount}</Td>
                <Td className="tabular text-right font-medium">{money(d.netSales)}</Td>
                <Td>{d.closed ? <Badge tone="ink">Closed {formatDateTime(d.closedAt).split(", ").at(-1)}</Badge> : <Badge>Open</Badge>}</Td>
                <Td className="text-right">
                  <Link href={`/finance/days/${d.date}`} aria-label={`Open ${d.date}`} className="text-hint hover:text-text">
                    <ChevronRight className="inline size-4" />
                  </Link>
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
