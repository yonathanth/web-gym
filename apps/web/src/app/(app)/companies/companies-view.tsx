"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { companySchema, type CompanySummary } from "@gym/shared";
import { Archive, ArchiveRestore, Building2, Pencil, Plus, Search } from "lucide-react";
import { useDeferredValue, useState, type FormEvent } from "react";
import { Alert, Button, Chip, EmptyState, IconButton, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { useCan } from "@/lib/session";

function CompanyDialog({ company, onClose }: { company: CompanySummary | null; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({
    name: company?.name ?? "",
    tin: company?.tin ?? "",
    vatNumber: company?.vatNumber ?? "",
    phone: company?.phone ?? "",
    email: company?.email ?? "",
    region: company?.region ?? "",
    city: company?.city ?? "",
    address: company?.address ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = useMutation({
    mutationFn: (body: unknown) => api<CompanySummary>(company ? `/companies/${company.id}` : "/companies", { method: company ? "PATCH" : "POST", body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["companies"] });
      toast(company ? "Company saved" : "Company added");
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = companySchema.safeParse(form);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
    setErrors({});
    save.mutate(parsed.data);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={company ? `Edit ${company.name}` : "Add company"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="company-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="company-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
        <Field label="Registered name" required error={errors.name}>
          {(p) => <Input {...p} value={form.name} onChange={set("name")} autoFocus />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="TIN" required error={errors.tin}>{(p) => <Input {...p} inputMode="numeric" maxLength={10} value={form.tin} onChange={set("tin")} className="font-mono" />}</Field>
          <Field label="VAT number" error={errors.vatNumber}>{(p) => <Input {...p} value={form.vatNumber} onChange={set("vatNumber")} className="font-mono" />}</Field>
          <Field label="Phone" error={errors.phone}>{(p) => <Input {...p} type="tel" value={form.phone} onChange={set("phone")} />}</Field>
          <Field label="Email" error={errors.email}>{(p) => <Input {...p} type="email" value={form.email} onChange={set("email")} />}</Field>
          <Field label="Region" error={errors.region}>{(p) => <Input {...p} value={form.region} onChange={set("region")} />}</Field>
          <Field label="City" error={errors.city}>{(p) => <Input {...p} value={form.city} onChange={set("city")} />}</Field>
        </div>
        <Field label="Address" error={errors.address}>{(p) => <Input {...p} value={form.address} onChange={set("address")} />}</Field>
      </form>
    </Dialog>
  );
}

export function CompaniesView() {
  const canEdit = useCan()("members.manage");
  const client = useQueryClient();
  const [archived, setArchived] = useState(false);
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const [editing, setEditing] = useState<CompanySummary | "new" | null>(null);
  const companies = useQuery({
    queryKey: ["companies", { archived, q }],
    queryFn: () => api<CompanySummary[]>(`/companies?archived=${archived}&search=${encodeURIComponent(q)}`),
  });
  const toggle = useMutation({
    mutationFn: (c: CompanySummary) => api(`/companies/${c.id}/${c.archived ? "restore" : "archive"}`, { method: "POST" }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["companies"] }),
  });
  const rows = companies.data ?? [];

  return (
    <>
      <PageHeader
        title="Companies"
        subtitle="Business customers whose name and TIN go on the receipt."
        actions={
          canEdit && (
            <Button variant="brand" onClick={() => setEditing("new")}>
              <Plus /> Add company
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, TIN or phone" className="pl-10" aria-label="Search companies" />
        </div>
        <Chip selected={!archived} onClick={() => setArchived(false)}>
          Active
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
      {companies.isLoading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<Building2 />} title={q ? "No companies match" : archived ? "No archived companies" : "No companies yet"} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Company</Th>
              <Th>TIN</Th>
              <Th>Contact</Th>
              <Th>City</Th>
              <Th className="w-24" />
            </tr>
          </THead>
          <TBody>
            {rows.map((c) => (
              <Tr key={c.id}>
                <Td className="font-medium">{c.name}</Td>
                <Td className="font-mono text-[13px]">{c.tin}</Td>
                <Td className="text-hint">{[c.phone, c.email].filter(Boolean).join(" · ") || "—"}</Td>
                <Td className="text-hint">{c.city ?? "—"}</Td>
                <Td>
                  {canEdit && (
                    <div className="flex justify-end gap-1">
                      {!c.archived && (
                        <IconButton label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                          <Pencil />
                        </IconButton>
                      )}
                      <IconButton label={`${c.archived ? "Restore" : "Archive"} ${c.name}`} onClick={() => toggle.mutate(c)}>
                        {c.archived ? <ArchiveRestore /> : <Archive />}
                      </IconButton>
                    </div>
                  )}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {editing && <CompanyDialog company={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
