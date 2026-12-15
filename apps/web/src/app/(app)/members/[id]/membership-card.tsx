"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AREAS, businessToday, cancelSchema, freezeSchema, type MembershipSummary } from "@gym/shared";
import { Ban, Pause, Play, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MemberPicker, MembershipStatusBadge } from "../member-ui";
import { Badge, Button, Card, IconButton } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

export function MembershipCard({ membership: m, currentMemberId }: { membership: MembershipSummary; currentMemberId: string }) {
  const can = useCan();
  const client = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<"freeze" | "cancel" | "add" | null>(null);
  const [freeze, setFreeze] = useState({ startDate: businessToday(), days: "7", reason: "" });
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const done = (message: string) => {
    void client.invalidateQueries({ queryKey: ["members"] });
    void client.invalidateQueries({ queryKey: ["memberships"] });
    setDialog(null);
    setError(null);
    toast(message);
  };
  const act = useMutation({
    mutationFn: ({ path, method = "POST", body }: { path: string; method?: "POST" | "DELETE"; body?: unknown; message: string }) => api<MembershipSummary>(`/memberships/${m.id}${path}`, { method, body }),
    onSuccess: (_r, v) => done(v.message),
    onError: (e) => setError(e instanceof ApiError ? e.message : "Something went wrong"),
  });

  const manage = can("members.manage");
  const live = m.status !== "cancelled" && m.status !== "expired";
  const ongoingFreeze = m.freezes.find((f) => !f.ended && f.days > 0);
  const freezeLeft = m.maxFreezeDays - m.freezeDaysUsed;

  return (
    <Card className={m.status === "cancelled" || m.status === "expired" ? "opacity-75" : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold">{m.planName}</h3>
            <MembershipStatusBadge status={m.status} />
          </div>
          <p className="mt-0.5 text-sm text-hint">
            <span className="font-mono">{m.number}</span> · {m.access.map((a) => AREAS[a]).join(" + ")} · {money(m.price)}
          </p>
        </div>
        <div className="text-right">
          <p className="tabular text-sm font-medium">
            {formatDate(m.startDate)} – {formatDate(m.endDate)}
          </p>
          {m.daysLeft !== null && <p className="text-[13px] text-hint">{m.daysLeft} day{m.daysLeft === 1 ? "" : "s"} left</p>}
        </div>
      </div>

      {m.status === "pending_payment" && (
        <div className="mt-3">
          <Alert tone="warning">Collect payment at the point of sale to activate this membership.</Alert>
        </div>
      )}
      {m.status === "cancelled" && m.cancelReason && <p className="mt-3 text-sm text-hint">Cancelled: {m.cancelReason}</p>}

      {m.kind === "group" && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold tracking-wide text-hint uppercase">
            Members {m.members.length}/{m.maxMembers}
          </p>
          <ul className="flex flex-col gap-1">
            {m.members.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {x.id === currentMemberId ? (
                    <span className="font-medium">{x.fullName}</span>
                  ) : (
                    <Link href={`/members/${x.id}`} className="font-medium hover:underline">
                      {x.fullName}
                    </Link>
                  )}
                  <span className="ml-2 font-mono text-xs text-hint">{x.memberNumber}</span>
                  {x.id === m.owner.id && <Badge className="ml-2">Owner</Badge>}
                </span>
                {manage && live && x.id !== m.owner.id && (
                  <IconButton label={`Remove ${x.fullName}`} onClick={() => act.mutate({ path: `/members/${x.id}`, method: "DELETE", message: `${x.fullName} removed` })}>
                    <UserMinus />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {m.freezes.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold tracking-wide text-hint uppercase">
            Freezes · {m.freezeDaysUsed} of {m.maxFreezeDays} days used
          </p>
          <ul className="flex flex-col gap-1 text-sm">
            {m.freezes.map((f) => (
              <li key={f.id} className="flex justify-between gap-2">
                <span>
                  {formatDate(f.startDate)} – {formatDate(f.endDate)} <span className="text-hint">· {f.reason}</span>
                </span>
                <span className="tabular text-hint">{f.days} d</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && !dialog && (
        <div className="mt-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      )}

      {manage && live && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-separator-subtle pt-4">
          {m.kind === "group" && m.members.length < m.maxMembers && (
            <Button size="sm" variant="secondary" onClick={() => setDialog("add")}>
              <UserPlus /> Add person
            </Button>
          )}
          {ongoingFreeze ? (
            <Button size="sm" variant="secondary" onClick={() => act.mutate({ path: `/freezes/${ongoingFreeze.id}/end`, message: "Freeze ended" })} loading={act.isPending}>
              <Play /> End freeze
            </Button>
          ) : (
            m.status !== "pending_payment" &&
            freezeLeft > 0 && (
              <Button size="sm" variant="secondary" onClick={() => setDialog("freeze")}>
                <Pause /> Freeze
              </Button>
            )
          )}
          <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger" onClick={() => setDialog("cancel")}>
            <Ban /> Cancel
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={dialog === "freeze"}
        onClose={() => setDialog(null)}
        title="Freeze membership"
        description={`Days frozen are added to the end date. ${freezeLeft} day${freezeLeft === 1 ? "" : "s"} left on this plan.`}
        confirmLabel="Freeze"
        loading={act.isPending}
        error={dialog === "freeze" ? error : null}
        onConfirm={() => {
          const parsed = freezeSchema.safeParse({ ...freeze, days: Number(freeze.days) });
          if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the form");
          act.mutate({ path: "/freezes", body: parsed.data, message: "Membership frozen" });
        }}
      >
        <div className="grid grid-cols-2 gap-4">
          <Field label="From">{(p) => <Input {...p} type="date" value={freeze.startDate} min={businessToday()} onChange={(e) => setFreeze({ ...freeze, startDate: e.target.value })} />}</Field>
          <Field label="Days">{(p) => <Input {...p} inputMode="numeric" value={freeze.days} onChange={(e) => setFreeze({ ...freeze, days: e.target.value.replace(/\D/g, "") })} />}</Field>
        </div>
        <Field label="Reason">{(p) => <Textarea {...p} value={freeze.reason} onChange={(e) => setFreeze({ ...freeze, reason: e.target.value })} placeholder="e.g. Travelling, injury" />}</Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === "cancel"}
        onClose={() => setDialog(null)}
        title={`Cancel ${m.number}?`}
        description={m.status === "pending_payment" ? "It hasn't been paid, so nothing needs refunding." : "Access stops immediately. Any refund is handled separately at the point of sale."}
        confirmLabel="Cancel membership"
        tone="danger"
        loading={act.isPending}
        error={dialog === "cancel" ? error : null}
        onConfirm={() => {
          const parsed = cancelSchema.safeParse({ reason });
          if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Give a reason");
          act.mutate({ path: "/cancel", body: parsed.data, message: "Membership cancelled" });
        }}
      >
        <Field label="Reason">{(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === "add"}
        onClose={() => setDialog(null)}
        title="Add a person"
        description={`${m.maxMembers - m.members.length} place${m.maxMembers - m.members.length === 1 ? "" : "s"} left. Add them as a member first if they're new.`}
        confirmLabel="Close"
        onConfirm={() => setDialog(null)}
        error={dialog === "add" ? error : null}
      >
        <MemberPicker exclude={m.members.map((x) => x.id)} onPick={(x) => act.mutate({ path: "/members", body: { memberId: x.id }, message: `${x.fullName} added` })} />
      </ConfirmDialog>
    </Card>
  );
}
