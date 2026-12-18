"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AREAS, passProductSchema, type Area, type DayPassSummary, type PassProductSummary } from "@gym/shared";
import { Archive, ArchiveRestore, Dumbbell, Pencil, Plus, Sparkles, Ticket } from "lucide-react";
import { useState } from "react";
import { Badge, type BadgeTone, Button, Card, CardHeader, Chip, EmptyState, IconButton, IconTile, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { useCheckInEnabled } from "@/lib/app-settings";
import { useDefaultVatBp } from "@/lib/app-settings";
import { birrInput, money, parseBirr } from "@/lib/money";
import { useCan } from "@/lib/session";

const PASS_STATUS: Record<DayPassSummary["status"], { label: string; tone: BadgeTone }> = {
  valid: { label: "Valid", tone: "success" },
  used: { label: "Used", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
  void: { label: "Cancelled", tone: "danger" },
  not_started: { label: "Not yet valid", tone: "info" },
};

function PassDialog({ pass, onClose }: { pass: PassProductSummary | null; onClose: () => void }) {
  const defaultVatBp = useDefaultVatBp();
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({
    name: pass?.name ?? "",
    description: pass?.description ?? "",
    area: pass?.area ?? ("gym" as Area),
    price: birrInput(pass?.price),
    vat: String((pass?.taxRateBp ?? defaultVatBp) / 100),
    priceIncludesTax: pass?.priceIncludesTax ?? true,
    validityDays: String(pass?.validityDays ?? 1),
    entries: String(pass?.entries ?? 1),
  });
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = useMutation({
    mutationFn: (body: unknown) => (pass ? api(`/catalog/pass-types/${pass.id}`, { method: "PATCH", body }) : api("/catalog/pass-types", { method: "POST", body })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["catalog", "passes"] });
      toast(pass ? "Day pass saved" : "Day pass created");
      onClose();
    },
  });

  const submit = () => {
    const price = parseBirr(form.price);
    if (price === null) return setError("Enter a price like 800");
    const parsed = passProductSchema.safeParse({
      ...form,
      price,
      taxRateBp: Math.round(Number(form.vat) * 100),
      validityDays: Number(form.validityDays),
      entries: Number(form.entries),
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the form");
    setError(null);
    save.mutate(parsed.data);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={pass ? `Edit ${pass.name}` : "New day pass"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || save.error) && <Alert tone="danger">{error ?? (save.error as ApiError).message}</Alert>}
        <Field label="Name">{(p) => <Input {...p} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Spa day, Gym day pass" autoFocus />}</Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Area">
            {(p) => (
              <Select {...p} value={form.area} onChange={(e) => set("area", e.target.value as Area)}>
                {(Object.keys(AREAS) as Area[]).map((a) => (
                  <option key={a} value={a}>
                    {AREAS[a]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Price">{(p) => <MoneyInput {...p} value={form.price} onChange={(v) => set("price", v)} />}</Field>
          <Field label="Valid for (days)" hint="1 means the day it's sold">
            {(p) => <Input {...p} inputMode="numeric" value={form.validityDays} onChange={(e) => set("validityDays", e.target.value.replace(/\D/g, ""))} />}
          </Field>
          <Field label="Entries">{(p) => <Input {...p} inputMode="numeric" value={form.entries} onChange={(e) => set("entries", e.target.value.replace(/\D/g, ""))} />}</Field>
          <Field label="VAT %">{(p) => <Input {...p} inputMode="decimal" value={form.vat} onChange={(e) => set("vat", e.target.value.replace(/[^\d.]/g, ""))} />}</Field>
        </div>
        <Toggle checked={form.priceIncludesTax} onChange={(v) => set("priceIncludesTax", v)} label="Price includes VAT" />
        <Field label="Description">{(p) => <Textarea {...p} value={form.description} onChange={(e) => set("description", e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

export function PassesView() {
  const can = useCan();
  const client = useQueryClient();
  const [archived, setArchived] = useState(false);
  const checkIn = useCheckInEnabled();
  const [editing, setEditing] = useState<PassProductSummary | "new" | null>(null);
  const types = useQuery({ queryKey: ["catalog", "passes", { archived }], queryFn: () => api<PassProductSummary[]>(`/catalog/pass-types?archived=${archived}`) });
  const today = useQuery({ queryKey: ["day-passes", "today"], queryFn: () => api<DayPassSummary[]>("/day-passes"), enabled: can(["checkin.operate", "members.view", "sales.view"], "any") });
  const toggle = useMutation({
    mutationFn: (p: PassProductSummary) => api(`/catalog/pass-types/${p.id}/${p.archived ? "restore" : "archive"}`, { method: "POST" }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["catalog", "passes"] }),
  });
  const rows = types.data?.filter((p) => p.archived === archived) ?? [];
  const manage = can("catalog.manage");

  return (
    <>
      <PageHeader
        title="Day passes"
        subtitle={checkIn ? "Single-visit access for walk-ins. Each pass sold gets a code to scan at the door." : "Single-visit access for walk-ins."}
        actions={
          manage && (
            <Button variant="brand" onClick={() => setEditing("new")}>
              <Plus /> New day pass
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
      {types.isLoading ? (
        <Skeleton className="h-36 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<Ticket />} title={archived ? "No archived day passes" : "No day passes yet"} body={archived ? undefined : "Create passes like Spa day or Gym day pass."} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((p) => (
            <Card key={p.id}>
              <div className="flex items-start gap-3">
                <IconTile tone={p.area === "spa" ? "violet" : "brand"}>{p.area === "spa" ? <Sparkles /> : <Dumbbell />}</IconTile>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold">{p.name}</h3>
                  <p className="text-sm text-hint">
                    {AREAS[p.area]} · {p.entries} entr{p.entries === 1 ? "y" : "ies"} · {p.validityDays === 1 ? "same day" : `${p.validityDays} days`}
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
              <p className="mt-1 text-[13px] text-hint">{p.issuedCount} sold</p>
            </Card>
          ))}
        </div>
      )}

      {today.data && (
        <Card className="mt-6">
          <CardHeader title="Valid today" description="Passes that can be used today. Passes are issued when they're sold." />
          {!today.data.length ? (
            <p className="text-sm text-hint">None yet today.</p>
          ) : (
            <Table className="border-0 shadow-none">
              <THead>
                <tr>
                  <Th>Code</Th>
                  <Th>Pass</Th>
                  <Th>Holder</Th>
                  <Th className="text-right">Used</Th>
                  <Th>Status</Th>
                </tr>
              </THead>
              <TBody>
                {today.data.map((d) => (
                  <Tr key={d.id}>
                    <Td className="font-mono font-medium">{d.code}</Td>
                    <Td>{d.productName}</Td>
                    <Td className="text-hint">{d.holderName ?? "—"}</Td>
                    <Td className="tabular text-right">
                      {d.entriesUsed}/{d.entriesAllowed}
                    </Td>
                    <Td>
                      <Badge tone={PASS_STATUS[d.status].tone}>{PASS_STATUS[d.status].label}</Badge>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}
      {editing && <PassDialog pass={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
