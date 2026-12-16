"use client";

import { useQuery } from "@tanstack/react-query";
import type { MembershipReport } from "@gym/shared";
import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, Card, CardHeader, Chip, PageHeader, Skeleton, StatCard, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money, percent } from "@/lib/money";
import { PrintHeading, RangeBar, rangeQuery, ReportActions, useRange } from "../range";

const WINDOWS = [7, 14, 30];

export function MembershipsView() {
  const { range } = useRange();
  const [days, setDays] = useState(14);
  const report = useQuery({
    queryKey: ["analytics", "memberships", range.from, range.to, days],
    queryFn: () => api<MembershipReport>(`/analytics/memberships?${rangeQuery(range)}&expiringDays=${days}`),
    placeholderData: (prev) => prev,
  });
  const r = report.data;

  return (
    <>
      <PageHeader title="Memberships" subtitle="Who joined, who renewed, who left, and who to call before they expire." />
      <RangeBar>
        <ReportActions report="memberships" />
      </RangeBar>
      <div className="print-area w-full">
        <PrintHeading title="Membership report" />
        {report.error && <Alert tone="danger">{(report.error as ApiError).message}</Alert>}
        {!r ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <StatCard label="Active today" value={r.activeNow} hint={`${r.activeMembersNow} people including group seats`} />
              <StatCard label="Sold in range" value={r.sold} hint={`${r.newMembers} new · ${r.renewals} renewals`} />
              <StatCard label="Expired in range" value={r.expired} hint={`${r.expired - r.churned} renewed`} />
              <StatCard
                label="Churn"
                value={r.churnRate === null ? "—" : percent(r.churnRate)}
                hint={`${r.churned} of ${r.activeAtStart} active at the start left without renewing`}
              />
            </div>

            <div className="grid gap-6 xl:grid-cols-5">
              <Card className="xl:col-span-2">
                <CardHeader title="Sales by plan" description="After refunds, including VAT." />
                {!r.byPlan.length ? (
                  <p className="text-sm text-hint">No memberships sold in this range.</p>
                ) : (
                  <Table className="border-0 shadow-none">
                    <THead>
                      <tr>
                        <Th>Plan</Th>
                        <Th className="text-right">Sold</Th>
                        <Th className="text-right">Net</Th>
                      </tr>
                    </THead>
                    <TBody>
                      {r.byPlan.map((p) => (
                        <Tr key={p.planName}>
                          <Td>{p.planName}</Td>
                          <Td className="tabular text-right">
                            {p.sold}
                            {p.refunded > 0 && <span className="block text-xs text-hint">{p.refunded} refunded</span>}
                          </Td>
                          <Td className="tabular text-right font-medium">{money(p.total)}</Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                )}
              </Card>

              <Card className="xl:col-span-3">
                <CardHeader
                  title="Expiring soon"
                  description={`Ending in the next ${days} days with no renewal yet.`}
                  aside={
                    <div className="flex gap-1.5 print:hidden">
                      {WINDOWS.map((w) => (
                        <Chip key={w} selected={days === w} onClick={() => setDays(w)}>
                          {w} days
                        </Chip>
                      ))}
                    </div>
                  }
                />
                {!r.expiring.length ? (
                  <p className="text-sm text-hint">Nobody is about to expire.</p>
                ) : (
                  <Table className="border-0 shadow-none">
                    <THead>
                      <tr>
                        <Th>Member</Th>
                        <Th>Plan</Th>
                        <Th>Ends</Th>
                      </tr>
                    </THead>
                    <TBody>
                      {r.expiring.map((e) => (
                        <Tr key={e.id}>
                          <Td>
                            <Link href={`/members/${e.owner.id}`} className="font-medium hover:underline">
                              {e.owner.fullName}
                            </Link>
                            <span className="block text-xs text-hint">
                              {e.owner.memberNumber}
                              {e.owner.phone ? ` · ${e.owner.phone}` : ""}
                            </span>
                          </Td>
                          <Td>{e.planName}</Td>
                          <Td className="whitespace-nowrap">
                            {formatDate(e.endDate)}
                            <span className="ml-2">
                              <Badge tone={e.daysLeft <= 3 ? "warning" : "neutral"}>{e.daysLeft === 0 ? "Today" : `${e.daysLeft} d`}</Badge>
                            </span>
                          </Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                )}
              </Card>
            </div>
            <p className="text-sm text-hint">
              New means the member had no earlier membership. Churn counts memberships that ended in the range with no later one for the same member.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
