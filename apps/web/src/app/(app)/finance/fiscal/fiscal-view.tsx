"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FISCAL_FILTERS, FISCAL_KINDS, type FiscalEntry, type FiscalFilter, type FiscalPage, type FiscalSummary } from "@gym/shared";
import { FileCheck2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FiscalBadge, InvoiceLink } from "@/components/finance/fiscal-ui";
import { Alert, Button, Chip, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { formatDateTime, timeAgo } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

const FILTERS = Object.entries(FISCAL_FILTERS) as [FiscalFilter, string][];
type Action = { kind: "resend" | "confirm"; entry: FiscalEntry };

function ActionDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const client = useQueryClient();
  const [irn, setIrn] = useState("");
  const [rrn, setRrn] = useState("");
  const { kind, entry } = action;
  const run = useMutation({
    mutationFn: () =>
      kind === "resend"
        ? api<FiscalEntry>(`/fiscal/${entry.id}/retry`, { method: "POST", body: { notRegistered: true } })
        : api<FiscalEntry>(`/fiscal/${entry.id}/confirm`, { method: "POST", body: { irn: irn.trim(), rrn: rrn.trim() } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["fiscal"] });
      void client.invalidateQueries({ queryKey: ["sales"] });
      onClose();
    },
  });
  const error = run.error ? (run.error as ApiError).message : null;

  if (kind === "resend") {
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={() => run.mutate()}
        title={`Send ${entry.reference} again?`}
        description={entry.state === "unconfirmed" ? "Only do this after checking with the provider that it was not registered. Otherwise the same sale is reported twice." : undefined}
        confirmLabel={entry.state === "unconfirmed" ? "It isn't registered, send again" : "Send again"}
        tone={entry.state === "unconfirmed" ? "danger" : "primary"}
        loading={run.isPending}
        error={error}
      />
    );
  }
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={() => run.mutate()}
      title={`Mark ${entry.reference} as registered`}
      description="Copy the numbers from the provider's system. This can't be changed afterwards."
      confirmLabel="Save"
      loading={run.isPending}
      disabled={irn.trim().length < 8}
      error={error}
    >
      <Field label="IRN" required>
        {(p) => <Input {...p} value={irn} onChange={(e) => setIrn(e.target.value)} className="font-mono" autoComplete="off" />}
      </Field>
      <Field label="RRN" hint="If there is one">
        {(p) => <Input {...p} value={rrn} onChange={(e) => setRrn(e.target.value)} className="font-mono" autoComplete="off" />}
      </Field>
    </ConfirmDialog>
  );
}

export function FiscalView() {
  const can = useCan();
  const [chosen, setFilter] = useState<FiscalFilter | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const summary = useQuery({ queryKey: ["fiscal", "summary"], queryFn: () => api<FiscalSummary>("/fiscal/summary"), refetchInterval: 10_000 });
  const s = summary.data;
  const manual = !!s?.manual;
  const filter = chosen ?? (manual ? "waiting" : "all");
  const filters = manual ? ([["waiting", "Not linked"], ["issued", "Linked"], ["all", "All"]] as [FiscalFilter, string][]) : FILTERS;
  const list = useInfiniteQuery({
    queryKey: ["fiscal", "list", filter],
    queryFn: ({ pageParam }) => api<FiscalPage>(`/fiscal?filter=${filter}${pageParam ? `&cursor=${pageParam}` : ""}`),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 10_000,
    enabled: !!s,
  });
  const rows = list.data?.pages.flatMap((p) => p.entries) ?? [];

  return (
    <>
      <PageHeader
        title={manual ? "SantimPay invoices" : "Fiscal receipts"}
        subtitle={manual ? "Make each invoice in SantimPay, then link it to the sale here. Anything not linked is still missing its invoice." : "Every sale and refund is sent to the fiscal provider in the background. Selling never waits for it."}
      />
      <div className="mb-4 flex flex-col gap-3">
        {s && !s.provider && <Alert title="No fiscal provider connected">Sales are not being sent. Follow the gym&apos;s current fiscal procedure.</Alert>}
        {s?.test && (
          <Alert tone="warning" title="Test mode">
            These receipts are made up by a simulator and have no legal value.
          </Alert>
        )}
        {s && s.attention > 0 && (
          <Alert tone="danger" title={`${s.attention} need${s.attention === 1 ? "s" : ""} attention`}>
            They won&apos;t be sent until someone checks them.
          </Alert>
        )}
        {list.error && <Alert tone="danger">{(list.error as ApiError).message}</Alert>}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {filters.map(([key, label]) => (
          <Chip key={key} selected={filter === key} onClick={() => setFilter(key)}>
            {label}
            {key === "attention" && s?.attention ? ` (${s.attention})` : key === "waiting" && s?.waiting ? ` (${s.waiting})` : ""}
          </Chip>
        ))}
      </div>
      {list.isPending ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<FileCheck2 />} title={manual && filter === "waiting" ? "Everything is linked" : "Nothing here"} body={filter === "attention" ? "No fiscal receipts need checking." : undefined} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Document</Th>
                <Th>Sale</Th>
                <Th>Created</Th>
                <Th className="text-right">Total</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </THead>
            <TBody>
              {rows.map((e) => (
                <Tr key={e.id}>
                  <Td>
                    <span className="font-mono font-medium whitespace-nowrap">{e.reference}</span>
                    <p className="text-xs text-hint">{[FISCAL_KINDS[e.kind], e.customer].filter(Boolean).join(" · ")}</p>
                  </Td>
                  <Td>
                    {can("sales.view") ? (
                      <Link href={`/sales/${e.sale.id}`} className="font-mono whitespace-nowrap hover:underline">
                        {e.sale.number}
                      </Link>
                    ) : (
                      <span className="font-mono">{e.sale.number}</span>
                    )}
                  </Td>
                  <Td>{formatDateTime(e.createdAt)}</Td>
                  <Td className="tabular text-right whitespace-nowrap">{money(e.total)}</Td>
                  <Td className="max-w-sm">
                    <FiscalBadge state={e.state} test={e.test} manual={e.manual} />
                    {e.irn && <p className="mt-1 truncate font-mono text-xs text-hint" title={e.irn}>{e.irn}</p>}
                    {e.lastError && <p className="mt-1 text-xs text-hint">{e.lastError}</p>}
                    {e.nextAttemptAt && e.attempts > 0 && (
                      <p className="text-xs text-hint">
                        Tried {e.attempts}×, next {timeAgo(e.nextAttemptAt).toLowerCase()}
                      </p>
                    )}
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-2">
                      {e.state === "unconfirmed" && (
                        <Button size="sm" variant="secondary" onClick={() => setAction({ kind: "confirm", entry: e })}>
                          Enter IRN
                        </Button>
                      )}
                      {e.manual && <InvoiceLink fiscal={e} title={`Link ${e.reference} to its invoice`} />}
                      {!e.manual && (e.state === "failed" || e.state === "unconfirmed" || (e.state === "pending" && e.attempts > 0)) && (
                        <Button size="sm" variant="secondary" onClick={() => setAction({ kind: "resend", entry: e })}>
                          Send again
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          {list.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
      {action && <ActionDialog action={action} onClose={() => setAction(null)} />}
    </>
  );
}
