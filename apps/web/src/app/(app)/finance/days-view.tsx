"use client";

import { useQuery } from "@tanstack/react-query";
import { addDays, businessToday, daysBetween, type DayListEntry } from "@gym/shared";
import { CalendarDays, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Field, Input, Toggle } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";

function DayStatus({ day, today }: { day: DayListEntry; today: string }) {
  if (day.closed) return <Badge tone="ink">Closed {formatDateTime(day.closedAt).split(", ").at(-1)}</Badge>;
  if (day.date === today) return <Badge tone="success">Open</Badge>;
  if (day.active) return <Badge tone="warning">Needs closing</Badge>;
  return <span className="text-sm text-hint">No activity</span>;
}

export function DaysView() {
  const today = businessToday();
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [showQuiet, setShowQuiet] = useState(false);
  const valid = !!from && !!to && from <= to && daysBetween(from, to) <= 366;
  const days = useQuery({ queryKey: ["finance", "days", from, to], queryFn: () => api<DayListEntry[]>(`/finance/days?from=${from}&to=${to}`), enabled: valid });
  const all = days.data ?? [];
  const rows = showQuiet ? all : all.filter((d) => d.active || d.date === today);
  const needsClosing = all.filter((d) => !d.closed && d.active && d.date < today).length;

  return (
    <>
      <PageHeader title="Business days" subtitle="Check each day's money, then close it. A closed day is locked: nothing more can be posted to it." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-44" />}</Field>
        <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} className="w-44" />}</Field>
        <div className="pb-1.5">
          <Toggle checked={showQuiet} onChange={setShowQuiet} label="Show quiet days" />
        </div>
      </div>
      {(!valid || needsClosing > 0 || days.error) && (
        <div className="mb-4 flex flex-col gap-3">
          {!valid && <Alert tone="warning">Pick a range of up to a year.</Alert>}
          {needsClosing > 0 && (
            <Alert tone="warning">
              {needsClosing} past day{needsClosing === 1 ? " has" : "s have"} activity and {needsClosing === 1 ? "is" : "are"} not closed yet.
            </Alert>
          )}
          {days.error && <Alert tone="danger">{(days.error as ApiError).message}</Alert>}
        </div>
      )}
      {days.isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : valid && !rows.length ? (
        <EmptyState icon={<CalendarDays />} title="No activity in this period" body={showQuiet ? undefined : "Turn on Show quiet days to see every date."} />
      ) : (
        rows.length > 0 && (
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
              {rows.map((d) => (
                <Tr key={d.date}>
                  <Td>
                    <Link href={`/finance/days/${d.date}`} className="font-medium hover:underline">
                      {formatDate(d.date)}
                    </Link>
                  </Td>
                  <Td className="tabular text-right">{d.saleCount}</Td>
                  <Td className="tabular text-right font-medium">{money(d.netSales)}</Td>
                  <Td>
                    <DayStatus day={d} today={today} />
                  </Td>
                  <Td className="text-right">
                    <Link href={`/finance/days/${d.date}`} aria-label={`Open ${d.date}`} className="text-hint hover:text-text">
                      <ChevronRight className="inline size-4" />
                    </Link>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )
      )}
    </>
  );
}
