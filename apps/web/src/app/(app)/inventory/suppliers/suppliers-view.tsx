"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supplierSchema, type SupplierSummary } from "@gym/shared";
import { Archive, ArchiveRestore, Pencil, Plus, Truck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge, Button, Chip, EmptyState, IconButton, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useCan } from "@/lib/session";

const EMPTY = { name: "", contactName: "", phone: "", email: "", tin: "", address: "", notes: "" };

function SupplierDialog({ supplier, onClose }: { supplier: SupplierSummary | null; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState(() =>
    supplier
      ? { name: supplier.name, contactName: supplier.contactName ?? "", phone: supplier.phone ?? "", email: supplier.email ?? "", tin: supplier.tin ?? "", address: supplier.address ?? "", notes: supplier.notes ?? "" }
      : EMPTY,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = useMutation({
    mutationFn: (body: unknown) => (supplier ? api(`/catalog/suppliers/${supplier.id}`, { method: "PATCH", body }) : api("/catalog/suppliers", { method: "POST", body })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["catalog", "suppliers"] });
      toast(supplier ? "Supplier saved" : "Supplier added");
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = supplierSchema.safeParse(form);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
    setErrors({});
    save.mutate(parsed.data);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={supplier ? `Edit ${supplier.name}` : "Add supplier"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="supplier-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
        <Field label="Business name" required error={errors.name}>
          {(p) => <Input {...p} value={form.name} onChange={set("name")} autoFocus />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contact person" error={errors.contactName}>{(p) => <Input {...p} value={form.contactName} onChange={set("contactName")} />}</Field>
          <Field label="Phone" error={errors.phone}>{(p) => <Input {...p} type="tel" value={form.phone} onChange={set("phone")} />}</Field>
          <Field label="Email" error={errors.email}>{(p) => <Input {...p} type="email" value={form.email} onChange={set("email")} />}</Field>
          <Field label="TIN" error={errors.tin}>{(p) => <Input {...p} inputMode="numeric" value={form.tin} onChange={set("tin")} className="font-mono" />}</Field>
        </div>
        <Field label="Address" error={errors.address}>{(p) => <Input {...p} value={form.address} onChange={set("address")} />}</Field>
        <Field label="Notes" error={errors.notes}>{(p) => <Textarea {...p} value={form.notes} onChange={set("notes")} />}</Field>
      </form>
    </Dialog>
  );
}

export function SuppliersView() {
  const can = useCan();
  const client = useQueryClient();
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<SupplierSummary | null | "new">(null);
  const canEdit = can(["catalog.manage", "inventory.receive"], "any");
  const suppliers = useQuery({
    queryKey: ["catalog", "suppliers", { archived }],
    queryFn: () => api<SupplierSummary[]>(`/catalog/suppliers?archived=${archived}`),
  });

  const toggleArchive = useMutation({
    mutationFn: (s: SupplierSummary) => api(`/catalog/suppliers/${s.id}/${s.archived ? "restore" : "archive"}`, { method: "POST" }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["catalog", "suppliers"] }),
  });

  const rows = suppliers.data?.filter((s) => s.archived === archived) ?? [];

  return (
    <>
      <PageHeader
        title="Suppliers"
        subtitle="Who you buy stock from."
        actions={
          canEdit && (
            <Button variant="brand" onClick={() => setEditing("new")}>
              <Plus /> Add supplier
            </Button>
          )
        }
      />
      <div className="mb-4 flex gap-2">
        <Chip selected={!archived} onClick={() => setArchived(false)}>
          Active
        </Chip>
        <Chip selected={archived} onClick={() => setArchived(true)}>
          Archived
        </Chip>
      </div>
      {toggleArchive.error && (
        <div className="mb-4">
          <Alert tone="danger">{(toggleArchive.error as ApiError).message}</Alert>
        </div>
      )}
      {suppliers.isLoading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<Truck />} title={archived ? "No archived suppliers" : "No suppliers yet"} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Supplier</Th>
              <Th>Contact</Th>
              <Th>TIN</Th>
              <Th className="text-right">Deliveries</Th>
              <Th>Last delivery</Th>
              <Th className="w-24" />
            </tr>
          </THead>
          <TBody>
            {rows.map((s) => (
              <Tr key={s.id}>
                <Td>
                  <p className="font-medium">{s.name}</p>
                  {s.address && <p className="text-[13px] text-hint">{s.address}</p>}
                </Td>
                <Td>
                  <p>{s.contactName ?? <span className="text-hint">—</span>}</p>
                  <p className="text-[13px] text-hint">{[s.phone, s.email].filter(Boolean).join(" · ")}</p>
                </Td>
                <Td className="font-mono text-[13px]">{s.tin ?? <span className="text-hint">—</span>}</Td>
                <Td className="tabular text-right">{s.receiptCount}</Td>
                <Td className="text-hint">{s.lastReceiptAt ? timeAgo(s.lastReceiptAt) : "Never"}</Td>
                <Td>
                  <div className="flex justify-end gap-1">
                    {canEdit && !s.archived && (
                      <IconButton label={`Edit ${s.name}`} onClick={() => setEditing(s)}>
                        <Pencil />
                      </IconButton>
                    )}
                    {can("catalog.manage") && (
                      <IconButton label={s.archived ? `Restore ${s.name}` : `Archive ${s.name}`} onClick={() => toggleArchive.mutate(s)}>
                        {s.archived ? <ArchiveRestore /> : <Archive />}
                      </IconButton>
                    )}
                    {s.archived && <Badge>Archived</Badge>}
                  </div>
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {editing && <SupplierDialog supplier={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
