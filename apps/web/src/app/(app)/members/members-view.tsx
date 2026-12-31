"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { MemberSummary } from "@gym/shared";
import { ChevronRight, FileSpreadsheet, Search, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { MemberForm } from "./member-form";
import { MemberStatusBadge } from "./member-ui";
import { Button, ButtonLink, Chip, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, download, type ApiError } from "@/lib/api";
import { useCheckInEnabled } from "@/lib/app-settings";
import { formatDate, timeAgo } from "@/lib/format";
import { useCan } from "@/lib/session";

const FILTERS = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "No active plan" },
  { value: "archived", label: "Archived" },
] as const;

export function MembersView() {
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<(typeof FILTERS)[number]["value"]>("");
  const searchParams = useSearchParams();
  const [adding, setAdding] = useState(() => searchParams.get("new") === "1");
  const deferred = useDeferredValue(search.trim());

  const params = new URLSearchParams();
  if (deferred) params.set("search", deferred);
  if (status) params.set("status", status);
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
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, phone or member number" className="pl-10" />
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Chip key={f.value} selected={status === f.value} onClick={() => setStatus(f.value)}>
              {f.label}
            </Chip>
          ))}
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
                  <MemberStatusBadge status={m.status} />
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
        description="Next, pick a membership for them on their page."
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
              router.push(`/members/${m.id}`);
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
