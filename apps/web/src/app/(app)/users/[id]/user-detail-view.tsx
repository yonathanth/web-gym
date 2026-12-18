"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { updateUserSchema, type RoleSummary, type TemporaryPasswordResponse, type UserDetail } from "@gym/shared";
import { ArrowLeft, KeyRound, LockOpen, LogOut, ShieldOff, UserCheck, UserX } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { EntityActivity } from "../../audit/entity-activity";
import { Badge, Button, Card, CardHeader, PageHeader, Skeleton } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, timeAgo } from "@/lib/format";
import { useCan, useMe } from "@/lib/session";
import { RolePicker } from "../role-picker";
import { TemporaryPasswordDialog } from "../temporary-password-dialog";
import { UserStatusBadge } from "../users-view";

type Action = "reset-password" | "unlock" | "reset-mfa" | "revoke-sessions" | "disable" | "enable";

const ACTIONS: Record<Action, { title: string; description: string; confirm: string; done: string; tone: "primary" | "danger" }> = {
  "reset-password": {
    title: "Reset password?",
    description: "They'll be signed out everywhere and get a temporary password to change at next sign-in.",
    confirm: "Reset password",
    done: "Password reset",
    tone: "danger",
  },
  unlock: { title: "Unlock account?", description: "Clears failed sign-in attempts so they can try again now.", confirm: "Unlock", done: "Account unlocked", tone: "primary" },
  "reset-mfa": {
    title: "Reset two-step sign-in?",
    description: "Use this if they lost their phone. They'll be signed out and must set it up again if their role requires it.",
    confirm: "Reset two-step",
    done: "Two-step sign-in reset",
    tone: "danger",
  },
  "revoke-sessions": { title: "Sign out everywhere?", description: "Ends all of their active sessions immediately.", confirm: "Sign out", done: "Signed out everywhere", tone: "danger" },
  disable: { title: "Disable this user?", description: "They're signed out now and can't sign in until enabled again. Their history is kept.", confirm: "Disable user", done: "User disabled", tone: "danger" },
  enable: { title: "Enable this user?", description: "They'll be able to sign in again with their current password.", confirm: "Enable user", done: "User enabled", tone: "primary" },
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <dt className="text-hint">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

function ProfileForm({ user, roles, canManage }: { user: UserDetail; roles: RoleSummary[]; canManage: boolean }) {
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ fullName: user.fullName, phone: user.phone ?? "", roleIds: user.roles.map((r) => r.id) });
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) => api<UserDetail>(`/users/${user.id}`, { method: "PATCH", body }),
    onSuccess: (updated) => {
      client.setQueryData(["users", user.id], updated);
      void client.invalidateQueries({ queryKey: ["users"], exact: false });
      void client.invalidateQueries({ queryKey: ["audit"] });
      toast("Changes saved");
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = updateUserSchema.safeParse({ ...form, phone: form.phone.trim() || null });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the form");
    setError(null);
    save.mutate(parsed.data);
  };

  const dirty =
    form.fullName !== user.fullName ||
    form.phone !== (user.phone ?? "") ||
    [...form.roleIds].sort().join() !== user.roles.map((r) => r.id).sort().join();

  return (
    <Card>
      <CardHeader title="Profile and roles" />
      <form onSubmit={submit} className="flex flex-col gap-4">
        {(error || save.error) && <Alert tone="danger">{error ?? (save.error as ApiError).message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">{(p) => <Input {...p} value={form.fullName} disabled={!canManage} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />}</Field>
          <Field label="Phone">{(p) => <Input {...p} type="tel" value={form.phone} disabled={!canManage} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
        </div>
        <Field label="Email" hint="Email can't be changed. Create a new user instead.">
          {(p) => <Input {...p} value={user.email} disabled />}
        </Field>
        <div>
          <p className="mb-1 text-sm font-medium">Roles</p>
          {canManage ? (
            <RolePicker roles={roles} value={form.roleIds} onChange={(roleIds) => setForm({ ...form, roleIds })} />
          ) : (
            <div className="flex flex-wrap gap-1">
              {user.roles.map((r) => (
                <Badge key={r.id}>{r.name}</Badge>
              ))}
            </div>
          )}
        </div>
        {canManage && (
          <Button type="submit" loading={save.isPending} disabled={!dirty} className="self-start">
            Save changes
          </Button>
        )}
      </form>
    </Card>
  );
}

export function UserDetailView({ id }: { id: string }) {
  const me = useMe();
  const can = useCan();
  const client = useQueryClient();
  const toast = useToast();
  const [action, setAction] = useState<Action | null>(null);
  const [temporary, setTemporary] = useState<TemporaryPasswordResponse | null>(null);

  const user = useQuery({ queryKey: ["users", id], queryFn: () => api<UserDetail>(`/users/${id}`) });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<RoleSummary[]>("/roles") });

  const run = useMutation({
    mutationFn: async (a: Action) => {
      if (a === "disable" || a === "enable") return api<UserDetail>(`/users/${id}`, { method: "PATCH", body: { status: a === "disable" ? "disabled" : "active" } });
      return api<UserDetail | TemporaryPasswordResponse | { revoked: number }>(`/users/${id}/${a}`, { method: "POST" });
    },
    onSuccess: (res, a) => {
      setAction(null);
      void client.invalidateQueries({ queryKey: ["users"] });
      void client.invalidateQueries({ queryKey: ["audit"] });
      if (res && typeof res === "object" && "temporaryPassword" in res) setTemporary(res);
      else toast(ACTIONS[a].done);
    },
  });

  if (user.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (user.error || !user.data) {
    return <EmptyState title="User not found" body={(user.error as ApiError | null)?.message} action={<Link href="/users" className="text-sm font-medium text-brand-ink">Back to users</Link>} />;
  }

  const u = user.data;
  const self = u.id === me.id;
  const canManage = can("users.manage");
  const targetIsOwner = u.roles.some((r) => r.isOwner);
  const targetIsAdmin = u.roles.some((r) => roles.data?.find((x) => x.id === r.id)?.permissions.includes("users.manage"));
  const manageable = canManage && (me.isOwner || (!targetIsOwner && !targetIsAdmin));

  return (
    <>
      <Link href="/users" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Users
      </Link>
      <PageHeader title={u.fullName} subtitle={u.email} actions={<UserStatusBadge user={u} />} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-6">
          {roles.data ? <ProfileForm key={u.id + u.roles.map((r) => r.id).join()} user={u} roles={roles.data} canManage={manageable} /> : <Skeleton className="h-80 rounded-2xl" />}
          <EntityActivity entityType="user" entityId={u.id} />
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Sign-in and security" />
            <dl className="-my-2 divide-y divide-separator-subtle">
              <Row label="Last sign-in">{u.lastLoginAt ? <span title={formatDateTime(u.lastLoginAt)}>{timeAgo(u.lastLoginAt)}</span> : "Never"}</Row>
              <Row label="Two-step sign-in">{u.mfaEnabled ? <Badge tone="success" dot>On</Badge> : <Badge dot>Off</Badge>}</Row>
              <Row label="Password changed">{u.passwordChangedAt ? timeAgo(u.passwordChangedAt) : "Never"}</Row>
              {u.mustChangePassword && <Row label="Temporary password">Must change at sign-in</Row>}
              <Row label="Failed attempts">{u.failedLoginCount}</Row>
              {u.locked && <Row label="Locked until">{formatDateTime(u.lockedUntil)}</Row>}
              <Row label="Active sessions">{u.activeSessions}</Row>
              <Row label="Created">{formatDateTime(u.createdAt)}</Row>
            </dl>
          </Card>

          {manageable && !self && (
            <Card>
              <CardHeader title="Actions" />
              <div className="flex flex-col gap-2">
                {u.locked && (
                  <Button variant="secondary" onClick={() => setAction("unlock")}>
                    <LockOpen /> Unlock account
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setAction("reset-password")}>
                  <KeyRound /> Reset password
                </Button>
                {u.mfaEnabled && (
                  <Button variant="secondary" onClick={() => setAction("reset-mfa")}>
                    <ShieldOff /> Reset two-step sign-in
                  </Button>
                )}
                {u.activeSessions > 0 && (
                  <Button variant="secondary" onClick={() => setAction("revoke-sessions")}>
                    <LogOut /> Sign out everywhere
                  </Button>
                )}
                {!me.isOwner ? null : u.status === "active" ? (
                  <Button variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger" onClick={() => setAction("disable")}>
                    <UserX /> Disable user
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={() => setAction("enable")}>
                    <UserCheck /> Enable user
                  </Button>
                )}
              </div>
            </Card>
          )}
          {self && <Alert tone="info">This is you. Manage your password, two-step sign-in and sessions from Account &amp; security.</Alert>}
          {canManage && !manageable && !self && <Alert tone="info">{targetIsOwner ? "Only an owner can manage another owner." : "Only an owner can manage accounts that can manage users themselves."}</Alert>}
          {manageable && !self && !me.isOwner && <p className="text-sm text-hint">Only an owner can disable or re-enable accounts.</p>}
        </div>
      </div>

      {action && (
        <ConfirmDialog
          open
          onClose={() => (setAction(null), run.reset())}
          onConfirm={() => run.mutate(action)}
          title={ACTIONS[action].title}
          description={ACTIONS[action].description}
          confirmLabel={ACTIONS[action].confirm}
          tone={ACTIONS[action].tone}
          loading={run.isPending}
          error={run.error instanceof ApiError ? run.error.message : null}
        />
      )}
      {temporary && <TemporaryPasswordDialog open onClose={() => setTemporary(null)} name={temporary.user.fullName} password={temporary.temporaryPassword} />}
    </>
  );
}
