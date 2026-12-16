"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AREAS, formatDuration, planSchema, type Area, type PlanSummary } from "@gym/shared";
import { Archive, ArchiveRestore, Pencil, Plus, User, Users } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Chip, EmptyState, IconButton, IconTile, PageHeader, Skeleton } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { useDefaultVatBp } from "@/lib/app-settings";
import { birrInput, money, parseBirr } from "@/lib/money";
import { useCan } from "@/lib/session";

function PlanDialog({ plan, onClose }: { plan: PlanSummary | null; onClose: () => void }) {
  const defaultVatBp = useDefaultVatBp();
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({
    name: plan?.name ?? "",
    description: plan?.description ?? "",
    kind: plan?.kind ?? ("single" as "single" | "group"),
    maxMembers: String(plan?.maxMembers ?? 2),
    durationValue: String(plan?.durationValue ?? 1),
    durationUnit: plan?.durationUnit ?? ("month" as PlanSummary["durationUnit"]),
    price: birrInput(plan?.price),
    vat: String((plan?.taxRateBp ?? defaultVatBp) / 100),
    priceIncludesTax: plan?.priceIncludesTax ?? true,
    access: plan?.access ?? (["gym"] as Area[]),
    maxFreezeDays: String(plan?.maxFreezeDays ?? 0),
  });
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = useMutation({
    mutationFn: (body: unknown) => (plan ? api(`/catalog/plans/${plan.id}`, { method: "PATCH", body }) : api("/catalog/plans", { method: "POST", body })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["catalog", "plans"] });
      toast(plan ? "Plan saved" : "Plan created");
      onClose();
    },
  });

  const submit = () => {
    const price = parseBirr(form.price);
    if (price === null) return setError("Enter a price like 2500");
    const parsed = planSchema.safeParse({
      ...form,
      maxMembers: Number(form.maxMembers),
      durationValue: Number(form.durationValue),
      price,
      taxRateBp: Math.round(Number(form.vat) * 100),
      maxFreezeDays: Number(form.maxFreezeDays || 0),
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the form");
    setError(null);
    save.mutate(parsed.data);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={plan ? `Edit ${plan.name}` : "New membership plan"}
      description={plan ? "Changes apply to new memberships only. Existing ones keep what they were sold with." : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={save.isPending}>
            Save plan
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || save.error) && <Alert tone="danger">{error ?? (save.error as ApiError).message}</Alert>}
        <Field label="Name">{(p) => <Input {...p} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Monthly gym" autoFocus />}</Field>
        <div className="flex gap-2">
          <Chip selected={form.kind === "single"} onClick={() => set("kind", "single")}>
            One person
          </Chip>
          <Chip selected={form.kind === "group"} onClick={() => set("kind", "group")}>
            Group or family
          </Chip>
        </div>
        <div className="grid grid-cols-2 gap-4">
          {form.kind === "group" && (
            <Field label="People covered">{(p) => <Input {...p} inputMode="numeric" value={form.maxMembers} onChange={(e) => set("maxMembers", e.target.value.replace(/\D/g, ""))} />}</Field>
          )}
          <Field label="Length">{(p) => <Input {...p} inputMode="numeric" value={form.durationValue} onChange={(e) => set("durationValue", e.target.value.replace(/\D/g, ""))} />}</Field>
          <Field label="Unit">
            {(p) => (
              <Select {...p} value={form.durationUnit} onChange={(e) => set("durationUnit", e.target.value as PlanSummary["durationUnit"])}>
                <option value="day">Days</option>
                <option value="week">Weeks</option>
                <option value="month">Months</option>
                <option value="year">Years</option>
              </Select>
            )}
          </Field>
          <Field label="Price">{(p) => <MoneyInput {...p} value={form.price} onChange={(v) => set("price", v)} />}</Field>
          <Field label="VAT %">{(p) => <Input {...p} inputMode="decimal" value={form.vat} onChange={(e) => set("vat", e.target.value.replace(/[^\d.]/g, ""))} />}</Field>
          <Field label="Freeze days allowed" hint="0 means no freezing">
            {(p) => <Input {...p} inputMode="numeric" value={form.maxFreezeDays} onChange={(e) => set("maxFreezeDays", e.target.value.replace(/\D/g, ""))} />}
          </Field>
        </div>
        <Toggle checked={form.priceIncludesTax} onChange={(v) => set("priceIncludesTax", v)} label="Price includes VAT" />
        <div>
          <p className="text-sm font-medium">Access</p>
          <div className="-mx-3">
            {(Object.keys(AREAS) as Area[]).map((a) => (
              <Checkbox key={a} label={AREAS[a]} checked={form.access.includes(a)} onChange={(on) => set("access", on ? [...form.access, a] : form.access.filter((x) => x !== a))} />
            ))}
          </div>
        </div>
        <Field label="Description">{(p) => <Textarea {...p} value={form.description} onChange={(e) => set("description", e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

export function PlansView() {
  const can = useCan();
  const client = useQueryClient();
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<PlanSummary | "new" | null>(null);
  const plans = useQuery({ queryKey: ["catalog", "plans", { archived }], queryFn: () => api<PlanSummary[]>(`/catalog/plans?archived=${archived}`) });
  const toggle = useMutation({
    mutationFn: (p: PlanSummary) => api(`/catalog/plans/${p.id}/${p.archived ? "restore" : "archive"}`, { method: "POST" }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["catalog", "plans"] }),
  });
  const rows = plans.data?.filter((p) => p.archived === archived) ?? [];
  const manage = can("catalog.manage");

  return (
    <>
      <PageHeader
        title="Membership plans"
        subtitle="What you sell: length, price, who it covers and where they can go."
        actions={
          manage && (
            <Button variant="brand" onClick={() => setEditing("new")}>
              <Plus /> New plan
            </Button>
          )
        }
      />
      <div className="mb-4 flex gap-2">
        <Chip selected={!archived} onClick={() => setArchived(false)}>
          On sale
        </Chip>
        <Chip selected={archived} onClick={() => setArchived(true)}>
          Archived
        </Chip>
      </div>
      {plans.isLoading ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<Users />} title={archived ? "No archived plans" : "No plans yet"} body={archived ? undefined : "Create plans like Monthly gym, Quarterly, or Family of four."} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((p) => (
            <Card key={p.id}>
              <div className="flex items-start gap-3">
                <IconTile>{p.kind === "group" ? <Users /> : <User />}</IconTile>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold">{p.name}</h3>
                  <p className="text-sm text-hint">
                    {formatDuration(p.durationValue, p.durationUnit)} · {p.kind === "group" ? `up to ${p.maxMembers} people` : "1 person"}
                  </p>
                </div>
                {manage && (
                  <div className="flex">
                    {!p.archived && (
                      <IconButton label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                        <Pencil />
                      </IconButton>
                    )}
                    <IconButton label={p.archived ? `Restore ${p.name}` : `Archive ${p.name}`} onClick={() => toggle.mutate(p)}>
                      {p.archived ? <ArchiveRestore /> : <Archive />}
                    </IconButton>
                  </div>
                )}
              </div>
              <p className="tabular mt-4 text-2xl font-bold tracking-tight">{money(p.price)}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {p.access.map((a) => (
                  <Badge key={a} tone="brand">
                    {AREAS[a]}
                  </Badge>
                ))}
                {p.maxFreezeDays > 0 && <Badge>{p.maxFreezeDays} freeze days</Badge>}
                <Badge>{p.activeCount} active</Badge>
              </div>
              {p.description && <p className="mt-3 text-sm text-hint">{p.description}</p>}
            </Card>
          ))}
        </div>
      )}
      {editing && <PlanDialog plan={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
