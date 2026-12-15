"use client";

import { useQuery } from "@tanstack/react-query";
import type { AuditPage } from "@gym/shared";
import Link from "next/link";
import { Card, CardHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime, timeAgo } from "@/lib/format";
import { useCan } from "@/lib/session";
import { actionLabel } from "./audit-format";

export function EntityActivity({ entityType, entityId }: { entityType: string; entityId: string }) {
  const can = useCan();
  const enabled = can("audit.view");
  const log = useQuery({
    queryKey: ["audit", { entityType, entityId, limit: 8 }],
    queryFn: () => api<AuditPage>(`/audit?entityType=${entityType}&entityId=${entityId}&limit=8`),
    enabled,
  });
  if (!enabled) return null;

  return (
    <Card>
      <CardHeader
        title="Recent activity"
        aside={
          <Link href={`/audit?entityType=${entityType}&entityId=${entityId}`} className="text-sm font-medium text-brand-ink hover:underline">
            View all
          </Link>
        }
      />
      {log.isLoading ? (
        <Skeleton className="h-24" />
      ) : !log.data?.entries.length ? (
        <p className="text-sm text-hint">Nothing recorded yet.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {log.data.entries.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{actionLabel(e.action)}</p>
                <p className="truncate text-hint">{e.actor ? `by ${e.actor.fullName}` : "by system"}</p>
              </div>
              <time dateTime={e.at} title={formatDateTime(e.at)} className="shrink-0 text-[13px] text-hint">
                {timeAgo(e.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
