"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { businessToday, type MembershipSummary, type MemberSummary, type PendingMembership, type PosCatalog } from "@gym/shared";
import { Plus, Search, X } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { MemberPicker } from "../members/member-ui";
import { Button, Card, CardHeader, IconButton } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

export function MembershipTab({ plans, inCart, onAdd }: { plans: PosCatalog["plans"]; inCart: string[]; onAdd: (m: PendingMembership) => void }) {
  const can = useCan();
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search.trim());
  const pending = useQuery({
    queryKey: ["pos", "pending-memberships", deferred],
    queryFn: () => api<PendingMembership[]>(`/pos/pending-memberships${deferred ? `?search=${encodeURIComponent(deferred)}` : ""}`),
  });

  const [member, setMember] = useState<MemberSummary | null>(null);
  const [planId, setPlanId] = useState("");
  const [startDate, setStartDate] = useState(businessToday());
  const create = useMutation({
    mutationFn: () => api<MembershipSummary>("/memberships", { method: "POST", body: { planId, ownerId: member!.id, memberIds: [], startDate } }),
    onSuccess: (m) => {
      const plan = plans.find((p) => p.id === planId)!;
      onAdd({ id: m.id, number: m.number, planName: m.planName, price: m.price, taxRateBp: plan.taxRateBp, priceIncludesTax: plan.priceIncludesTax, startDate: m.startDate, endDate: m.endDate, owner: m.owner });
      setMember(null);
      setPlanId("");
      void client.invalidateQueries({ queryKey: ["pos", "pending-memberships"] });
    },
  });
  const rows = (pending.data ?? []).filter((m) => !inCart.includes(m.id));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {can("members.manage") && (
        <Card>
          <CardHeader title="New membership" description="Group memberships with more people are set up on the member's page." />
          <div className="flex flex-col gap-3">
            {create.error && <Alert tone="danger">{(create.error as ApiError).message}</Alert>}
            {member ? (
              <div className="flex items-center justify-between rounded-xl border border-separator px-3 py-2">
                <span>
                  <span className="font-medium">{member.fullName}</span> <span className="text-sm text-hint">{member.memberNumber}</span>
                </span>
                <IconButton label="Change member" onClick={() => setMember(null)}>
                  <X />
                </IconButton>
              </div>
            ) : (
              <MemberPicker onPick={setMember} />
            )}
            <Field label="Plan">
              {(p) => (
                <Select {...p} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                  <option value="">Choose a plan</option>
                  {plans.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name} · {pl.durationLabel} · {money(pl.price)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Starts">{(p) => <Input {...p} type="date" min={businessToday()} value={startDate} onChange={(e) => setStartDate(e.target.value)} />}</Field>
            <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!member || !planId}>
              <Plus /> Add to cart
            </Button>
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Waiting for payment" description="Memberships created earlier that haven't been paid." />
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search member or MS number" className="pl-10" />
        </div>
        {!rows.length ? (
          <p className="text-sm text-hint">{pending.isLoading ? "Loading…" : "Nothing waiting."}</p>
        ) : (
          <ul className="-mx-2 flex flex-col">
            {rows.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => onAdd(m)} className="flex w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-pill">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{m.owner.fullName}</span>
                    <span className="block text-sm text-hint">
                      {m.planName} · from {formatDate(m.startDate)} · {m.number}
                    </span>
                  </span>
                  <span className="tabular shrink-0 font-semibold">{money(m.price)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
