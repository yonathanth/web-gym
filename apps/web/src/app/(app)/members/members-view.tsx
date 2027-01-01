"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { MEMBER_STANDINGS, type MemberStanding, type MemberStats, type MemberSummary } from "@gym/shared";
import { ChevronRight, FileSpreadsheet, Search, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { MemberForm } from "./member-form";
import { MemberStatusBadge } from "./member-ui";
import { Button, ButtonLink, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, download, type ApiError } from "@/lib/api";
import { useCheckInEnabled } from "@/lib/app-settings";
import { formatDate, timeAgo } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useCan } from "@/lib/session";

type Filter = "" | MemberStanding | "archived";

const CARDS: { value: Filter; label: string; dot?: string; optional?: boolean }[] = [
  { value: "", label: "Total members" },
  { value: "active", label: MEMBER_STANDINGS.active, dot: "bg-emerald-500" },
  { value: "expired", label: MEMBER_STANDINGS.expired, dot: "bg-red-500" },
  { value: "pending_payment", label: MEMBER_STANDINGS.pending_payment, dot: "bg-amber-500" },
  { value: "frozen", label: MEMBER_STANDINGS.frozen, dot: "bg-sky-600" },
  { value: "none", label: MEMBER_STANDINGS.none, dot: "bg-neutral-400" },
  { value: "scheduled", label: MEMBER_STANDINGS.scheduled, dot: "bg-violet-600", optional: true },
  { value: "archived", label: "Archived", dot: "bg-neutral-300", optional: true },
];

function StatusCards({ selected, onSelect }: { selected: Filter; onSelect: (f: Filter) => void }) {
  const stats = useQuery({ queryKey: ["members", "stats"], queryFn: () => api<MemberStats>("/members/stats") });
  const count = (f: Filter) => stats.data?.[f || "total"];
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
      {CARDS.filter((c) => !c.optional || count(c.value) || selected === c.value).map((c) => (
        <button
          key={c.value}
          type="button"
          aria-pressed={selected === c.value}
          onClick={() => onSelect(c.value)}
          className={cn("rounded-2xl border bg-surface p-4 text-left shadow-card transition-colors", selected === c.value ? "border-ink" : "border-separator hover:border-neutral-300")}
        >
          <span className="flex items-center gap-2 text-sm text-hint">
            {c.dot && <span className={cn("size-2 rounded-full", c.dot)} />}
            {c.label}
          </span>
          <span className="tabular mt-1 block text-2xl font-bold tracking-tight text-text">{count(c.value) ?? "—"}</span>
        </button>
      ))}
    </div>
  );
}

export function MembersView() {
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Filter>("");
  const searchParams = useSearchParams();
  const [adding, setAdding] = useState(() => searchParams.get("new") === "1");
  const deferred = useDeferredValue(search.trim());

  const params = new URLSearchParams();
  if (deferred) params.set("search", deferred);
  if (status) params.set(status === "archived" ? "status" : "membership", status);
  const checkIn = useCheckInEnabled();
  const members = useQuery({
    queryKey: ["members", "list", { search: deferred, status }],
    queryFn: () => api<MemberSummary[]>(`/members?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Members"
        subtitle="Everyone with a membership, past or present."
        actions={
          <div className="flex flex-wrap gap-2">
            {can("settings.manage") && (
              <ButtonLink href="/members/import" variant="secondary">
                <FileSpreadsheet /> Import
              </ButtonLink>
            )}
            {can("members.export") && <ExportMembers />}
            {can("members.manage") && (
              <Button variant="brand" onClick={() => setAdding(true)}>
                <UserPlus /> Add member
              </Button>
            )}
          </div>
        }
      />
      <StatusCards selected={status} onSelect={setStatus} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, phone or member number" className="pl-10" />
        </div>
      </div>

      {members.isLoading ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : members.error ? (
        <Alert tone="danger">{(members.error as ApiError).message}</Alert>
      ) : !members.data?.length ? (
        <EmptyState icon={<Users />} title={deferred || status ? "No members match" : "No members yet"} body={deferred || status ? undefined : "Add your first member to sell them a membership."} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Member</Th>
              <Th>Phone</Th>
              <Th>Plan</Th>
              <Th>Valid until</Th>
              {checkIn && <Th>Last visit</Th>}
              <Th>Status</Th>
              <Th className="w-8" />
            </tr>
          </THead>
          <TBody>
            {members.data.map((m) => (
              <Tr key={m.id} className="relative">
                <Td>
                  <Link href={`/members/${m.id}`} className="font-medium after:absolute after:inset-0 hover:underline">
                    {m.fullName}
                  </Link>
                  <p className="font-mono text-xs text-hint">{m.memberNumber}</p>
                </Td>
                <Td className="text-hint">{m.phone ?? "—"}</Td>
                <Td>{m.currentPlan ?? <span className="text-hint">—</span>}</Td>
                <Td className="tabular">{m.validUntil ? formatDate(m.validUntil) : <span className="text-hint">—</span>}</Td>
                {checkIn && <Td className="text-hint">{m.lastCheckInAt ? timeAgo(m.lastCheckInAt) : "Never"}</Td>}
                <Td>
                  <MemberStatusBadge status={m.status} membership={m.membership} />
                </Td>
                <Td>
                  <ChevronRight className="size-4 text-hint-light" />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}

      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add member"
        description="Next, you choose their membership."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-member">
              Add member
            </Button>
          </>
        }
      >
        {adding && (
          <MemberForm
            id="new-member"
            onSaved={(m) => {
              setAdding(false);
              toast(`${m.fullName} added as ${m.memberNumber}`);
              router.push(`/members/${m.id}?membership=new`);
            }}
          />
        )}
      </Dialog>
    </>
  );
}

function ExportMembers() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await download("/exports/members");
        } catch (e) {
          toast((e as ApiError).message, "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      <FileSpreadsheet /> Export
    </Button>
  );
}
