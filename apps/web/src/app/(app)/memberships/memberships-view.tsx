"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { MembershipSummary } from "@gym/shared";
import { CreditCard } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MembershipStatusBadge } from "../members/member-ui";
import { Chip, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/money";

const FILTERS = [
  { key: "active", label: "Active", query: "status=active" },
  { key: "expiring", label: "Ending in 7 days", query: "expiringWithinDays=7" },
  { key: "pending", label: "Awaiting payment", query: "status=pending_payment" },
  { key: "frozen", label: "Frozen", query: "status=frozen" },
  { key: "scheduled", label: "Starts later", query: "status=scheduled" },
  { key: "expired", label: "Expired", query: "status=expired" },
  { key: "cancelled", label: "Cancelled", query: "status=cancelled" },
] as const;

export function MembershipsView() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>(FILTERS[0]);
  const list = useQuery({
    queryKey: ["memberships", filter.key],
    queryFn: () => api<MembershipSummary[]>(`/memberships?${filter.query}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Memberships" subtitle="Who's covered, until when, and who needs a reminder to renew." />
      <div className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Chip key={f.key} selected={filter.key === f.key} onClick={() => setFilter(f)}>
            {f.label}
          </Chip>
        ))}
      </div>
      {list.isLoading ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : list.error ? (
        <Alert tone="danger">{(list.error as ApiError).message}</Alert>
      ) : !list.data?.length ? (
        <EmptyState icon={<CreditCard />} title="Nothing here" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Membership</Th>
              <Th>Owner</Th>
              <Th className="text-right">People</Th>
              <Th>Valid</Th>
              <Th className="text-right">Days left</Th>
              <Th className="text-right">Price</Th>
              <Th>Status</Th>
            </tr>
          </THead>
          <TBody>
            {list.data.map((m) => (
              <Tr key={m.id} className="relative">
                <Td>
                  <Link href={`/members/${m.owner.id}`} className="font-medium after:absolute after:inset-0 hover:underline">
                    {m.planName}
                  </Link>
                  <p className="font-mono text-xs text-hint">{m.number}</p>
                </Td>
                <Td>
                  {m.owner.fullName}
                  <p className="font-mono text-xs text-hint">{m.owner.memberNumber}</p>
                </Td>
                <Td className="tabular text-right">
                  {m.members.length}/{m.maxMembers}
                </Td>
                <Td className="tabular whitespace-nowrap text-hint">
                  {formatDate(m.startDate)} – {formatDate(m.endDate)}
                </Td>
                <Td className="tabular text-right">{m.daysLeft ?? "—"}</Td>
                <Td className="tabular text-right">{money(m.price)}</Td>
                <Td>
                  <MembershipStatusBadge status={m.status} />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
