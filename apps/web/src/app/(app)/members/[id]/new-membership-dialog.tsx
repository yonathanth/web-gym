"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, AREAS, businessToday, formatDuration, periodEnd, type MemberDetail, type MemberSummary, type MembershipSummary, type PlanSummary } from "@gym/shared";
import { X } from "lucide-react";
import { useState } from "react";
import { MemberPicker } from "../member-ui";
import { Badge, Button, IconButton } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/money";

export function NewMembershipDialog({ member, onClose }: { member: MemberDetail; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const plans = useQuery({ queryKey: ["catalog", "plans"], queryFn: () => api<PlanSummary[]>("/catalog/plans") });
  const latestEnd = member.memberships.filter((m) => m.status === "active" || m.status === "frozen" || m.status === "scheduled").map((m) => m.endDate).sort().at(-1);
  const defaultStart = latestEnd && latestEnd >= businessToday() ? addDays(latestEnd, 1) : businessToday();

  const [planId, setPlanId] = useState("");
  const [startDate, setStartDate] = useState(defaultStart);
  const [others, setOthers] = useState<MemberSummary[]>([]);
  const plan = plans.data?.find((p) => p.id === planId);

  const create = useMutation({
    mutationFn: () => api<MembershipSummary>("/memberships", { method: "POST", body: { planId, ownerId: member.id, memberIds: others.map((o) => o.id), startDate } }),
    onSuccess: (m) => {
      void client.invalidateQueries({ queryKey: ["members"] });
      void client.invalidateQueries({ queryKey: ["memberships"] });
      toast(`${m.number} created. Collect payment to activate it.`);
      onClose();
    },
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={`New membership for ${member.fullName}`}
      description="It stays inactive until it's paid for at the point of sale."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!plan}>
            Create membership
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {create.error && <Alert tone="danger">{(create.error as ApiError).message}</Alert>}
        <Field label="Plan">
          {(p) => (
            <Select {...p} value={planId} onChange={(e) => (setPlanId(e.target.value), setOthers([]))}>
              <option value="">Choose a plan</option>
              {plans.data?.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.name} · {formatDuration(pl.durationValue, pl.durationUnit)} · {money(pl.price)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Starts" hint={latestEnd && defaultStart !== businessToday() ? `Current membership runs to ${formatDate(latestEnd)}` : undefined}>
          {(p) => <Input {...p} type="date" value={startDate} min={businessToday()} onChange={(e) => setStartDate(e.target.value)} />}
        </Field>
        {plan && (
          <div className="rounded-xl bg-neutral-50 p-3 text-sm">
            <p>
              Valid <span className="font-medium">{formatDate(startDate)}</span> to <span className="font-medium">{formatDate(periodEnd(startDate, plan.durationValue, plan.durationUnit))}</span>
            </p>
            <p className="text-hint">
              {plan.access.map((a) => AREAS[a]).join(" + ")} · {plan.maxFreezeDays ? `up to ${plan.maxFreezeDays} freeze days` : "no freezing"}
            </p>
          </div>
        )}
        {plan?.kind === "group" && (
          <div>
            <p className="mb-1 text-sm font-medium">
              Who else is on it? <span className="font-normal text-hint">({others.length + 1}/{plan.maxMembers})</span>
            </p>
            <div className="mb-2 flex flex-wrap gap-2">
              <Badge tone="ink">{member.fullName} · owner</Badge>
              {others.map((o) => (
                <span key={o.id} className="inline-flex items-center gap-1 rounded-full bg-pill py-0.5 pr-1 pl-2.5 text-xs font-semibold">
                  {o.fullName}
                  <IconButton label={`Remove ${o.fullName}`} className="size-5 [&_svg]:size-3" onClick={() => setOthers((xs) => xs.filter((x) => x.id !== o.id))}>
                    <X />
                  </IconButton>
                </span>
              ))}
            </div>
            {others.length + 1 < plan.maxMembers && <MemberPicker exclude={[member.id, ...others.map((o) => o.id)]} onPick={(m) => setOthers((xs) => [...xs, m])} />}
          </div>
        )}
      </div>
    </Dialog>
  );
}
