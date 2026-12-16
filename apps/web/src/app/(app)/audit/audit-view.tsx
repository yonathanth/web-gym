"use client";

import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import type { AuditEntry, AuditPage, AuditVerifyResponse } from "@gym/shared";
import { ChevronDown, FileSpreadsheet, ScrollText, ShieldAlert, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import { Badge, Button, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, download, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { describeUserAgent, formatDateTime } from "@/lib/format";
import { ACTION_GROUPS, actionLabel, actionTone } from "./audit-format";

function Json({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined) return null;
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs font-semibold tracking-wide text-hint uppercase">{label}</p>
      <pre className="overflow-x-auto rounded-xl border border-separator bg-neutral-50 p-3 font-mono text-[12px] leading-relaxed">{JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}

function Details({ entry }: { entry: AuditEntry }) {
  return (
    <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-hint">
        <span>Entry #{entry.id}</span>
        {entry.entityType && (
          <span>
            {entry.entityType} <span className="font-mono">{entry.entityId}</span>
          </span>
        )}
        <span>{describeUserAgent(entry.userAgent)}</span>
        {entry.requestId && <span className="font-mono">req {entry.requestId.slice(0, 8)}</span>}
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Json label="Before" value={entry.before} />
        <Json label="After" value={entry.after} />
        <Json label="Details" value={entry.meta} />
      </div>
    </div>
  );
}

export function AuditView() {
  const params = useSearchParams();
  const entityType = params.get("entityType") ?? "";
  const entityId = params.get("entityId") ?? "";
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const toast = useToast();

  const filters = { action, from, to, entityType, entityId };
  const log = useInfiniteQuery({
    queryKey: ["audit", filters],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: "50" });
      for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
      if (pageParam) q.set("cursor", String(pageParam));
      return api<AuditPage>(`/audit?${q.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const verify = useMutation({ mutationFn: () => api<AuditVerifyResponse>("/audit/verify") });
  const entries = log.data?.pages.flatMap((p) => p.entries) ?? [];

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Every sign-in and change, in order. Entries can't be edited or deleted."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={exporting}
              onClick={async () => {
                setExporting(true);
                const q = new URLSearchParams();
                for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
                try {
                  await download(`/audit/export?${q.toString()}`);
                } catch (e) {
                  toast((e as ApiError).message, "error");
                } finally {
                  setExporting(false);
                }
              }}
            >
              <FileSpreadsheet /> Export
            </Button>
            <Button variant="secondary" onClick={() => verify.mutate()} loading={verify.isPending}>
              <ShieldCheck /> Verify integrity
            </Button>
          </div>
        }
      />

      {verify.data && (
        <div className="mb-4">
          {verify.data.ok ? (
            <Alert tone="success" title="The log is intact">
              All {verify.data.checked.toLocaleString()} entries are linked and unchanged.
            </Alert>
          ) : (
            <Alert tone="danger" title="Tampering detected">
              The chain breaks at entry #{verify.data.brokenAt}. Entries from there on can't be trusted. Report this to the owner.
            </Alert>
          )}
        </div>
      )}
      {verify.error && (
        <div className="mb-4">
          <Alert tone="danger">{(verify.error as ApiError).message}</Alert>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Field label="Activity">
            {(p) => (
              <Select {...p} value={action} onChange={(e) => setAction(e.target.value)}>
                {ACTION_GROUPS.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="w-44">
          <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />}</Field>
        </div>
        <div className="w-44">
          <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
        {entityType && (
          <Link href="/audit" className="mb-2.5 inline-flex items-center gap-1 rounded-full bg-pill px-3 py-1.5 text-sm text-hint hover:text-text">
            Only this {entityType} <X className="size-3.5" />
          </Link>
        )}
      </div>

      {log.isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : log.error ? (
        <Alert tone="danger">{(log.error as ApiError).message}</Alert>
      ) : !entries.length ? (
        <EmptyState icon={<ScrollText />} title="Nothing recorded for these filters" />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>When</Th>
                <Th>Activity</Th>
                <Th>By</Th>
                <Th>Address</Th>
                <Th className="w-10" />
              </tr>
            </THead>
            <TBody>
              {entries.map((e) => {
                const expanded = open === e.id;
                const tone = actionTone(e.action);
                return (
                  <Fragment key={e.id}>
                    <Tr className={cn("cursor-pointer", expanded && "bg-neutral-50/70")}>
                      <Td className="tabular whitespace-nowrap text-hint" onClick={() => setOpen(expanded ? null : e.id)}>
                        {formatDateTime(e.at)}
                      </Td>
                      <Td onClick={() => setOpen(expanded ? null : e.id)}>
                        <span className="inline-flex items-center gap-2">
                          {tone === "danger" && <ShieldAlert className="size-4 text-danger" />}
                          <span className="font-medium">{actionLabel(e.action)}</span>
                          {tone !== "neutral" && tone !== "danger" && <Badge tone={tone === "brand" ? "brand" : "warning"}>{e.action.split(".")[0]}</Badge>}
                        </span>
                      </Td>
                      <Td onClick={() => setOpen(expanded ? null : e.id)}>
                        {e.actor ? (
                          <Link href={`/users/${e.actor.id}`} onClick={(ev) => ev.stopPropagation()} className="hover:underline">
                            {e.actor.fullName}
                          </Link>
                        ) : (
                          <span className="text-hint">{(e.meta as { email?: string } | null)?.email ?? "System"}</span>
                        )}
                      </Td>
                      <Td className="font-mono text-[13px] text-hint" onClick={() => setOpen(expanded ? null : e.id)}>
                        {e.ip ?? "—"}
                      </Td>
                      <Td>
                        <button type="button" aria-label={expanded ? "Hide details" : "Show details"} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : e.id)} className="grid size-7 place-items-center rounded-lg text-hint hover:bg-pill">
                          <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} />
                        </button>
                      </Td>
                    </Tr>
                    {expanded && (
                      <tr className="bg-neutral-50/70">
                        <td colSpan={5}>
                          <Details entry={e} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </TBody>
          </Table>
          {log.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" onClick={() => log.fetchNextPage()} loading={log.isFetchingNextPage}>
                Load older entries
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
