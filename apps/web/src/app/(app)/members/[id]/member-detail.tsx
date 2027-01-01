"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AREAS, type CheckInEntry, type MemberDetail } from "@gym/shared";
import { useCheckInEnabled } from "@/lib/app-settings";
import { Archive, ArchiveRestore, ArrowLeft, CreditCard, Plus, Printer, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { EntityActivity } from "../../audit/entity-activity";
import { MemberForm } from "../member-form";
import { MemberStatusBadge } from "../member-ui";
import { MembershipCard } from "./membership-card";
import { NewMembershipDialog } from "./new-membership-dialog";
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

type CardData = { memberNumber: string; fullName: string; qrDataUrl: string };

function MemberCardPanel({ member }: { member: MemberDetail }) {
  const can = useCan();
  const client = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const card = useQuery({ queryKey: ["members", member.id, "card"], queryFn: () => api<CardData>(`/members/${member.id}/card`) });
  const reissue = useMutation({
    mutationFn: () => api<CardData>(`/members/${member.id}/card/reissue`, { method: "POST" }),
    onSuccess: (c) => {
      client.setQueryData(["members", member.id, "card"], c);
      setConfirm(false);
      toast("New card issued. The old one no longer works.");
    },
  });

  return (
    <Card>
      <CardHeader title="Member card" description="Scan at the door. Print it or show it on a phone." />
      {card.data ? (
        <div className="print-area flex items-center gap-4 rounded-2xl border border-separator p-4">
          <img src={card.data.qrDataUrl} alt={`Card QR code for ${card.data.fullName}`} width={120} height={120} />
          <div>
            <p className="text-lg font-bold tracking-tight">{card.data.fullName}</p>
            <p className="font-mono text-sm text-hint">{card.data.memberNumber}</p>
          </div>
        </div>
      ) : (
        <Skeleton className="h-36" />
      )}
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => window.print()} disabled={!card.data}>
          <Printer /> Print
        </Button>
        {can("members.manage") && (
          <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
            <RefreshCw /> Replace lost card
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => reissue.mutate()}
        title="Replace this card?"
        description="The current card stops working immediately."
        confirmLabel="Issue new card"
        tone="danger"
        loading={reissue.isPending}
        error={reissue.error instanceof ApiError ? reissue.error.message : null}
      />
    </Card>
  );
}

export function MemberDetailView({ id }: { id: string }) {
  const can = useCan();
  const client = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const justAdded = useSearchParams().get("membership") === "new";
  const [creating, setCreating] = useState(justAdded && can("members.manage"));
  const closeMembership = () => {
    setCreating(false);
    if (justAdded) router.replace(`/members/${id}`);
  };
  const checkIn = useCheckInEnabled();
  const member = useQuery({ queryKey: ["members", id], queryFn: () => api<MemberDetail>(`/members/${id}`) });
  const visits = useQuery({ queryKey: ["check-ins", "member", id], queryFn: () => api<CheckInEntry[]>(`/check-ins?memberId=${id}&limit=20`), enabled: checkIn && can(["members.view", "checkin.operate"], "any") });

  const archive = useMutation({
    mutationFn: (archived: boolean) => api<MemberDetail>(`/members/${id}/${archived ? "archive" : "restore"}`, { method: "POST" }),
    onSuccess: (m) => {
      void client.invalidateQueries({ queryKey: ["members"] });
      toast(m.status === "archived" ? "Member archived" : "Member restored");
    },
  });

  if (member.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!member.data) return <EmptyState title="Member not found" body={(member.error as ApiError | null)?.message} />;
  const m = member.data;
  const archived = m.status === "archived";

  return (
    <>
      <Link href="/members" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Members
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {m.fullName} <MemberStatusBadge status={m.status} membership={m.membership} />
          </span>
        }
        subtitle={
          <span>
            <span className="font-mono">{m.memberNumber}</span>
            {m.phone ? ` · ${m.phone}` : ""}
            {` · Registered ${formatDate(m.createdAt)}`}
          </span>
        }
        actions={
          can("members.manage") && (
            <>
              <Button variant="ghost" onClick={() => archive.mutate(!archived)} loading={archive.isPending}>
                {archived ? <ArchiveRestore /> : <Archive />} {archived ? "Restore" : "Archive"}
              </Button>
              {!archived && (
                <Button variant="brand" onClick={() => setCreating(true)}>
                  <Plus /> New membership
                </Button>
              )}
            </>
          )
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <h2 className="text-[15px] font-semibold">Memberships</h2>
          {!m.memberships.length ? (
            <EmptyState icon={<CreditCard />} title="No memberships yet" body={can("members.manage") ? "Create one, then take payment at the point of sale." : undefined} />
          ) : (
            m.memberships.map((ms) => <MembershipCard key={ms.id} membership={ms} currentMemberId={m.id} />)
          )}

          {m.pastInvoices.length > 0 && (
            <Card>
              <CardHeader title="Past payments" description="From before this system." />
              <ul className="flex flex-col gap-2 text-sm">
                {m.pastInvoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3">
                    <span>
                      <span className={i.number ? "font-mono font-medium" : "font-medium"}>{i.number ?? "No invoice number"}</span>
                      <span className="text-hint">{` · ${[formatDate(i.date), i.service].filter(Boolean).join(" · ")}`}</span>
                    </span>
                    <span className="tabular">{i.amount === null ? "—" : money(i.amount)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {checkIn && (
            <Card>
              <CardHeader title="Recent visits" />
              {!visits.data?.length ? (
                <p className="text-sm text-hint">No visits recorded.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {visits.data.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-3">
                      <span className="tabular text-hint">{formatDateTime(v.at)}</span>
                      <span className="flex items-center gap-2">
                        <Badge>{AREAS[v.area]}</Badge>
                        {v.allowed ? <Badge tone="success">Allowed</Badge> : <Badge tone="danger">Turned away</Badge>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <MemberCardPanel member={m} />
          <Card>
            <CardHeader title="Profile" />
            <MemberForm key={m.fullName + (m.phone ?? "") + (m.notes ?? "")} id="member-profile" member={m} disabled={!can("members.manage") || archived} onSaved={() => toast("Profile saved")} />
            {can("members.manage") && !archived && (
              <Button type="submit" form="member-profile" className="mt-4">
                Save profile
              </Button>
            )}
          </Card>
          <EntityActivity entityType="member" entityId={m.id} />
        </div>
      </div>

      {creating && !archived && <NewMembershipDialog member={m} onClose={closeMembership} />}
    </>
  );
}
