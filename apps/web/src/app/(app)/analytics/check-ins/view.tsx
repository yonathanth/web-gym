"use client";

import { useQuery } from "@tanstack/react-query";
import { AREAS, type Area, type CheckInReport } from "@gym/shared";
import { HBarList } from "@/components/charts/bar-chart";
import { Heatmap, hourLabel } from "@/components/charts/heatmap";
import { Alert, Card, CardHeader, PageHeader, Skeleton, StatCard } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { PrintHeading, RangeBar, rangeQuery, ReportActions, useRange } from "../range";

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function CheckInsView() {
  const { range } = useRange();
  const report = useQuery({
    queryKey: ["analytics", "check-ins", range.from, range.to],
    queryFn: () => api<CheckInReport>(`/analytics/check-ins?${rangeQuery(range)}`),
    placeholderData: (prev) => prev,
  });
  const r = report.data;

  return (
    <>
      <PageHeader title="Check-ins" subtitle="When people come in. Use it to plan staff and cleaning." />
      <RangeBar>
        <ReportActions />
      </RangeBar>
      <div className="print-area w-full">
        <PrintHeading title="Check-in report" />
        {report.error && <Alert tone="danger">{(report.error as ApiError).message}</Alert>}
        {!r ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <StatCard label="Entries" value={r.allowed} hint={r.busiest ? `Busiest: ${DAY_NAMES[r.busiest.weekday - 1]} ${hourLabel(r.busiest.hour)}` : undefined} />
              <StatCard label="Different members" value={r.uniqueMembers} />
              <StatCard label="Day pass entries" value={r.passEntries} />
              <StatCard label="Turned away" value={r.denied} hint="Expired, frozen, wrong area or used up" />
            </div>
            <div className="grid gap-6 xl:grid-cols-4">
              <Card className="xl:col-span-3">
                <CardHeader title="Busy times" description="Entries by weekday and hour." />
                <Heatmap cells={r.cells} />
              </Card>
              <Card>
                <CardHeader title="By area" />
                <HBarList format={(v) => String(v)} rows={(Object.keys(AREAS) as Area[]).map((a) => ({ key: a, label: AREAS[a], value: r.byArea[a] }))} />
              </Card>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
