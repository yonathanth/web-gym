"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, businessToday, promotionSchema, PROMOTION_SCOPES, type PromotionKind, type PromotionScope, type PromotionStatus, type PromotionSummary } from "@gym/shared";
import { Archive, ArchiveRestore, BadgePercent, Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Alert, Badge, type BadgeTone, Button, Chip, EmptyState, IconButton, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { birrInput, money, parseBirr } from "@/lib/money";
import { useCan } from "@/lib/session";

const STATUS: Record<PromotionStatus, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
  used_up: { label: "Used up", tone: "warning" },
  archived: { label: "Archived", tone: "neutral" },
};

const valueLabel = (p: PromotionSummary) => (p.kind === "percent" ? `${p.value / 100}%` : money(p.value));

function PromotionDialog({ promotion, onClose }: { promotion: PromotionSummary | null; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({
    name: promotion?.name ?? "",
    code: promotion?.code ?? "",
    kind: (promotion?.kind ?? "percent") as PromotionKind,
    value: promotion ? (promotion.kind === "percent" ? String(promotion.value / 100) : birrInput(promotion.value)) : "",
    scope: (promotion?.scope ?? "all") as PromotionScope,
    minSpend: promotion?.minSpend ? birrInput(promotion.minSpend) : "",
    startsOn: promotion?.startsOn ?? businessToday(),
    endsOn: promotion?.endsOn ?? addDays(businessToday(), 30),
    usageLimit: promotion?.usageLimit ? String(promotion.usageLimit) : "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = useMutation({
    mutationFn: (body: unknown) => api<PromotionSummary>(promotion ? `/promotions/${promotion.id}` : "/promotions", { method: promotion ? "PATCH" : "POST", body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["promotions"] });
      void client.invalidateQueries({ queryKey: ["pos"] });
      toast(promotion ? "Promotion saved" : "Promotion added");
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = promotionSchema.safeParse({
      ...form,
      value: form.kind === "percent" ? Math.round(Number(form.value) * 100) : (parseBirr(form.value) ?? 0),
      minSpend: parseBirr(form.minSpend) ?? 0,
      usageLimit: form.usageLimit ? Number(form.usageLimit) : null,
    });
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
    setErrors({});
    save.mutate(parsed.data);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={promotion ? `Edit ${promotion.name}` : "Add promotion"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="promotion-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="promotion-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
        <Field label="Name" required error={errors.name}>{(p) => <Input {...p} value={form.name} onChange={set("name")} placeholder="e.g. New Year offer" autoFocus />}</Field>
        <Field label="Coupon code" error={errors.code} hint="Leave empty to apply it to every sale that qualifies">
          {(p) => <Input {...p} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} className="font-mono" />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Discount type">
            {(p) => (
              <Select {...p} value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as PromotionKind, value: "" }))}>
                <option value="percent">Percentage</option>
                <option value="amount">Fixed amount</option>
              </Select>
            )}
          </Field>
          <Field label={form.kind === "percent" ? "Percent off" : "Amount off"} required error={errors.value}>
            {(p) =>
              form.kind === "percent" ? (
                <Input {...p} inputMode="decimal" value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value.replace(/[^\d.]/g, "") }))} className="tabular" />
              ) : (
                <MoneyInput {...p} value={form.value} onChange={(v) => setForm((f) => ({ ...f, value: v }))} />
              )
            }
          </Field>
          <Field label="Applies to">
            {(p) => (
              <Select {...p} value={form.scope} onChange={set("scope")}>
                {Object.entries(PROMOTION_SCOPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Minimum spend" error={errors.minSpend}>{(p) => <MoneyInput {...p} value={form.minSpend} onChange={(v) => setForm((f) => ({ ...f, minSpend: v }))} />}</Field>
          <Field label="Starts" error={errors.startsOn}>{(p) => <Input {...p} type="date" value={form.startsOn} onChange={set("startsOn")} />}</Field>
          <Field label="Ends" error={errors.endsOn}>{(p) => <Input {...p} type="date" value={form.endsOn} onChange={set("endsOn")} />}</Field>
        </div>
        <Field label="Total uses allowed" error={errors.usageLimit} hint="Leave empty for no limit">
          {(p) => <Input {...p} inputMode="numeric" value={form.usageLimit} onChange={(e) => setForm((f) => ({ ...f, usageLimit: e.target.value.replace(/\D/g, "") }))} className="tabular" />}
        </Field>
      </form>
    </Dialog>
  );
}

export function PromotionsView() {
  const canEdit = useCan()("catalog.manage");
  const client = useQueryClient();
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<PromotionSummary | "new" | null>(null);
  const promotions = useQuery({ queryKey: ["promotions", { archived }], queryFn: () => api<PromotionSummary[]>(`/promotions?archived=${archived}`) });
  const toggle = useMutation({
    mutationFn: (p: PromotionSummary) => api(`/promotions/${p.id}/${archived ? "restore" : "archive"}`, { method: "POST" }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["promotions"] });
      void client.invalidateQueries({ queryKey: ["pos"] });
    },
  });
  const rows = promotions.data ?? [];

  return (
    <>
      <PageHeader
        title="Promotions"
        subtitle="Discounts the point of sale applies by itself, and coupon codes customers bring."
        actions={
          canEdit && (
            <Button variant="brand" onClick={() => setEditing("new")}>
              <Plus /> Add promotion
            </Button>
          )
        }
      />
      <div className="mb-4 flex gap-2">
        <Chip selected={!archived} onClick={() => setArchived(false)}>
          Current
        </Chip>
        <Chip selected={archived} onClick={() => setArchived(true)}>
          Archived
        </Chip>
      </div>
      {toggle.error && (
        <div className="mb-4">
          <Alert tone="danger">{(toggle.error as ApiError).message}</Alert>
        </div>
      )}
      {promotions.isLoading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<BadgePercent />} title={archived ? "No archived promotions" : "No promotions yet"} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Promotion</Th>
              <Th>Coupon</Th>
              <Th className="text-right">Discount</Th>
              <Th>Applies to</Th>
              <Th>Dates</Th>
              <Th className="text-right">Used</Th>
              <Th>Status</Th>
              <Th className="w-24" />
            </tr>
          </THead>
          <TBody>
            {rows.map((p) => (
              <Tr key={p.id}>
                <Td className="font-medium">{p.name}</Td>
                <Td className="font-mono text-[13px]">{p.code ?? <span className="font-sans text-hint">Automatic</span>}</Td>
                <Td className="tabular text-right font-medium whitespace-nowrap">{valueLabel(p)}</Td>
                <Td>
                  {PROMOTION_SCOPES[p.scope]}
                  {p.minSpend > 0 && <p className="text-xs text-hint">from {money(p.minSpend)}</p>}
                </Td>
                <Td className="whitespace-nowrap text-hint">
                  {formatDate(p.startsOn)} to {formatDate(p.endsOn)}
                </Td>
                <Td className="tabular text-right">
                  {p.used}
                  {p.usageLimit !== null && ` of ${p.usageLimit}`}
                </Td>
                <Td>
                  <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                </Td>
                <Td>
                  {canEdit && (
                    <div className="flex justify-end gap-1">
                      {!archived && (
                        <IconButton label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                          <Pencil />
                        </IconButton>
                      )}
                      <IconButton label={`${archived ? "Restore" : "Archive"} ${p.name}`} onClick={() => toggle.mutate(p)}>
                        {archived ? <ArchiveRestore /> : <Archive />}
                      </IconButton>
                    </div>
                  )}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {editing && <PromotionDialog promotion={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
