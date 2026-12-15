"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createUserSchema, type RoleSummary, type TemporaryPasswordResponse, type UserSummary } from "@gym/shared";
import { ChevronRight, Search, ShieldCheck, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState, type FormEvent } from "react";
import { Badge, Button, Chip, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useCan } from "@/lib/session";
import { RolePicker } from "./role-picker";
import { TemporaryPasswordDialog } from "./temporary-password-dialog";

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "disabled", label: "Disabled" },
] as const;

export function UserStatusBadge({ user }: { user: Pick<UserSummary, "status" | "locked"> }) {
  if (user.status === "disabled") return <Badge>Disabled</Badge>;
  if (user.locked) return <Badge tone="danger" dot>Locked</Badge>;
  return <Badge tone="success" dot>Active</Badge>;
}

function AddUserDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (res: TemporaryPasswordResponse) => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", roleIds: [] as string[] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<RoleSummary[]>("/roles"), enabled: open });

  const create = useMutation({
    mutationFn: (body: unknown) => api<TemporaryPasswordResponse>("/users", { method: "POST", body }),
    onSuccess: (res) => {
      void client.invalidateQueries({ queryKey: ["users"] });
      setForm({ fullName: "", email: "", phone: "", roleIds: [] });
      onCreated(res);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = createUserSchema.safeParse({ ...form, phone: form.phone.trim() || null });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a user"
      description="They'll get a temporary password and must change it at first sign-in."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="add-user" loading={create.isPending}>
            Create user
          </Button>
        </>
      }
    >
      <form id="add-user" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {create.error && <Alert tone="danger">{(create.error as ApiError).message}</Alert>}
        <Field label="Full name" required error={errors.fullName}>
          {(p) => <Input {...p} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoFocus />}
        </Field>
        <Field label="Email" required error={errors.email} hint="Used to sign in">
          {(p) => <Input {...p} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}
        </Field>
        <Field label="Phone" error={errors.phone}>
          {(p) => <Input {...p} type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+251 9..." />}
        </Field>
        <div>
          <p className="text-sm font-medium">
            Roles <span className="text-danger">*</span>
          </p>
          {errors.roleIds && <p className="mt-1 text-[13px] text-danger">{errors.roleIds}</p>}
          <div className="mt-1">
            {roles.data ? <RolePicker roles={roles.data} value={form.roleIds} onChange={(roleIds) => setForm({ ...form, roleIds })} /> : <Skeleton className="h-24" />}
          </div>
        </div>
      </form>
    </Dialog>
  );
}

export function UsersView() {
  const can = useCan();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | "active" | "disabled">("");
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<TemporaryPasswordResponse | null>(null);
  const deferredSearch = useDeferredValue(search.trim());

  const params = new URLSearchParams();
  if (deferredSearch) params.set("search", deferredSearch);
  if (status) params.set("status", status);
  const users = useQuery({
    queryKey: ["users", { search: deferredSearch, status }],
    queryFn: () => api<UserSummary[]>(`/users?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Staff who can sign in, and what roles they have."
        actions={
          can("users.manage") && (
            <Button variant="brand" onClick={() => setAdding(true)}>
              <UserPlus /> Add user
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or phone" className="pl-10" type="search" />
        </div>
        <div className="flex gap-2">
          {STATUS_FILTERS.map((f) => (
            <Chip key={f.value} selected={status === f.value} onClick={() => setStatus(f.value)}>
              {f.label}
            </Chip>
          ))}
        </div>
      </div>

      {users.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : users.error ? (
        <Alert tone="danger">{(users.error as ApiError).message}</Alert>
      ) : !users.data?.length ? (
        <EmptyState icon={<Users />} title={deferredSearch || status ? "No users match" : "No users yet"} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Name</Th>
              <Th>Roles</Th>
              <Th>Status</Th>
              <Th>Two-step</Th>
              <Th>Last sign-in</Th>
              <Th className="w-10" />
            </tr>
          </THead>
          <TBody>
            {users.data.map((u) => (
              <Tr key={u.id} className="relative">
                <Td>
                  <Link href={`/users/${u.id}`} className="font-medium after:absolute after:inset-0 hover:underline">
                    {u.fullName}
                  </Link>
                  <p className="text-[13px] text-hint">{u.email}</p>
                </Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {u.roles.map((r) => (
                      <Badge key={r.id} tone={r.isOwner ? "ink" : "neutral"}>
                        {r.name}
                      </Badge>
                    ))}
                  </div>
                </Td>
                <Td>
                  <UserStatusBadge user={u} />
                </Td>
                <Td>{u.mfaEnabled ? <ShieldCheck className="size-4 text-brand-ink" aria-label="On" /> : <span className="text-hint">Off</span>}</Td>
                <Td className="text-hint">{timeAgo(u.lastLoginAt)}</Td>
                <Td>
                  <ChevronRight className="size-4 text-hint-light" />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}

      <AddUserDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(res) => {
          setAdding(false);
          setCreated(res);
        }}
      />
      {created && <TemporaryPasswordDialog open onClose={() => setCreated(null)} name={created.user.fullName} password={created.temporaryPassword} />}
    </>
  );
}
