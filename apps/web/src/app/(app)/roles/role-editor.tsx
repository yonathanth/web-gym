"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MFA_REQUIRED_PERMISSIONS, PERMISSION_GROUPS, roleSchema, type Permission, type RoleSummary } from "@gym/shared";
import { ArrowLeft, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { EntityActivity } from "../audit/entity-activity";
import { Badge, Button, Card, CardHeader, PageHeader } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useAppSettings, useCheckInEnabled } from "@/lib/app-settings";
import { ME_KEY, useCan, useMe } from "@/lib/session";

export function RoleEditor({ role }: { role?: RoleSummary }) {
  const me = useMe();
  const can = useCan();
  const router = useRouter();
  const client = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [permissions, setPermissions] = useState<Set<Permission>>(new Set(role?.permissions ?? []));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const readOnly = !can("roles.manage") || !!role?.isOwner;
  const grantable = (p: Permission) => me.isOwner || me.permissions.includes(p);
  const canEditThis = !role || role.permissions.every(grantable);
  const locked = readOnly || !canEditThis;

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["roles"] });
    void client.invalidateQueries({ queryKey: ["audit"] });
    void client.invalidateQueries({ queryKey: ME_KEY });
  };

  const save = useMutation({
    mutationFn: (body: unknown) => (role ? api<RoleSummary>(`/roles/${role.id}`, { method: "PATCH", body }) : api<RoleSummary>("/roles", { method: "POST", body })),
    onSuccess: (saved) => {
      refresh();
      toast(role ? "Role saved" : "Role created");
      if (!role) router.replace(`/roles/${saved.id}`);
    },
  });

  const remove = useMutation({
    mutationFn: () => api(`/roles/${role!.id}`, { method: "DELETE" }),
    onSuccess: () => {
      refresh();
      toast("Role deleted");
      router.replace("/roles");
    },
  });

  const toggle = (keys: Permission[], on: boolean) => {
    setPermissions((current) => {
      const next = new Set(current);
      for (const k of keys) {
        if (!grantable(k)) continue;
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = roleSchema.safeParse({ name, description, permissions: [...permissions] });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the form");
    setError(null);
    save.mutate(parsed.data);
  };

  const checkIn = useCheckInEnabled();
  const mfaForAdmins = useAppSettings().data?.mfaForAdmins ?? false;
  const needsMfa = mfaForAdmins && MFA_REQUIRED_PERMISSIONS.some((p) => permissions.has(p));
  const shown = role?.isOwner ? new Set(PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key as Permission))) : permissions;

  return (
    <form onSubmit={submit}>
      <Link href="/roles" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Roles
      </Link>
      <PageHeader
        title={role ? role.name : "New role"}
        subtitle={role ? `${role.userCount} user${role.userCount === 1 ? "" : "s"} have this role` : "Choose exactly what people with this role can do."}
        actions={
          !locked && (
            <>
              {role && !role.isSystem && (
                <Button variant="ghost" onClick={() => setConfirmDelete(true)} className="text-danger hover:bg-danger-soft hover:text-danger">
                  <Trash2 /> Delete
                </Button>
              )}
              <Button type="submit" loading={save.isPending}>
                {role ? "Save changes" : "Create role"}
              </Button>
            </>
          )
        }
      />

      <div className="flex flex-col gap-4">
        {role?.isOwner && <Alert tone="info">The Owner role always has every permission, including ones added in future updates. It can't be edited or deleted.</Alert>}
        {role && !role.isOwner && !canEditThis && can("roles.manage") && (
          <Alert tone="warning">This role has permissions you don't have, so only someone with those permissions can change it.</Alert>
        )}
        {(error || save.error) && <Alert tone="danger">{error ?? (save.error as ApiError).message}</Alert>}
        {needsMfa && !role?.isOwner && (
          <Alert tone="info" title="Two-step sign-in required">
            This role includes admin permissions, so its users must set up two-step sign-in.
          </Alert>
        )}

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex flex-col gap-4">
            <Card>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Role name" required>
                  {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} disabled={locked} placeholder="e.g. Cashier" />}
                </Field>
                <Field label="Description">
                  {(p) => <Textarea {...p} value={description} onChange={(e) => setDescription(e.target.value)} disabled={locked} className="min-h-11" rows={1} />}
                </Field>
              </div>
            </Card>

            {PERMISSION_GROUPS.map((group) => {
              const perms = group.permissions.filter((p) => checkIn || p.key !== "checkin.operate");
              const keys = perms.map((p) => p.key as Permission);
              const selected = keys.filter((k) => shown.has(k)).length;
              return (
                <Card key={group.key} className="p-0">
                  <div className="flex items-center justify-between gap-3 border-b border-separator-subtle px-2 py-1">
                    <Checkbox
                      checked={selected === keys.length}
                      indeterminate={selected > 0 && selected < keys.length}
                      disabled={locked}
                      onChange={(on) => toggle(keys, on)}
                      label={<span className="text-[15px] font-semibold">{group.label}</span>}
                    />
                    <span className="pr-3 text-[13px] text-hint">
                      {selected}/{keys.length}
                    </span>
                  </div>
                  <div className="grid gap-x-2 p-2 md:grid-cols-2">
                    {perms.map((perm) => (
                      <Checkbox
                        key={perm.key}
                        checked={shown.has(perm.key)}
                        disabled={locked || !grantable(perm.key)}
                        onChange={(on) => toggle([perm.key], on)}
                        label={perm.label}
                        aside={"sensitive" in perm && perm.sensitive && <Badge tone="warning">Sensitive</Badge>}
                        description={perm.description}
                      />
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="flex flex-col gap-4">
            <Card className="xl:sticky xl:top-24">
              <CardHeader title="Summary" />
              <p className="text-3xl font-bold tracking-tight">{shown.size}</p>
              <p className="text-sm text-hint">permissions selected</p>
              {!me.isOwner && !locked && <p className="mt-3 text-[13px] text-hint">You can only give permissions that you have yourself.</p>}
            </Card>
            {role && <EntityActivity entityType="role" entityId={role.id} />}
          </div>
        </div>
      </div>

      {role && (
        <ConfirmDialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => remove.mutate()}
          title={`Delete ${role.name}?`}
          description={role.userCount ? `${role.userCount} user${role.userCount === 1 ? " has" : "s have"} this role. Move them to another role first.` : "This can't be undone. The change is kept in the audit log."}
          confirmLabel="Delete role"
          tone="danger"
          loading={remove.isPending}
          error={remove.error instanceof ApiError ? remove.error.message : null}
        />
      )}
    </form>
  );
}
