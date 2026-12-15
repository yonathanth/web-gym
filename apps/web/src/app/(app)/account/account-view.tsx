"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Me, RecoveryCodesResponse, SessionInfo } from "@gym/shared";
import { KeyRound, Laptop, LogOut, ShieldCheck, ShieldOff } from "lucide-react";
import { useState } from "react";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { CodeInput } from "@/components/auth/code-input";
import { MfaSetup } from "@/components/auth/mfa-setup";
import { PasswordInput } from "@/components/auth/password-input";
import { RecoveryCodes } from "@/components/auth/recovery-codes";
import { Badge, Button, Card, CardHeader, IconTile, PageHeader, Skeleton } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { describeUserAgent, formatDateTime, timeAgo } from "@/lib/format";
import { ME_KEY, useMe, useSignOut } from "@/lib/session";

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : error ? "Something went wrong." : null;
}

function TwoStepCard() {
  const me = useMe();
  const client = useQueryClient();
  const toast = useToast();
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [codesOpen, setCodesOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newCodes, setNewCodes] = useState<string[] | null>(null);

  const remaining = useQuery({
    queryKey: ["auth", "recovery-codes"],
    queryFn: () => api<{ remaining: number }>("/auth/mfa/recovery-codes"),
    enabled: me.mfaEnabled,
  });

  const disable = useMutation({
    mutationFn: () => api<Me>("/auth/mfa/disable", { method: "POST", body: { password, code } }),
    onSuccess: (updated) => {
      client.setQueryData(ME_KEY, updated);
      setDisableOpen(false);
      toast("Two-step sign-in turned off");
    },
  });

  const regenerate = useMutation({
    mutationFn: () => api<RecoveryCodesResponse>("/auth/mfa/recovery-codes", { method: "POST", body: { password } }),
    onSuccess: (res) => {
      setNewCodes(res.recoveryCodes);
      setPassword("");
      void remaining.refetch();
    },
  });

  const resetFields = () => {
    setPassword("");
    setCode("");
    disable.reset();
    regenerate.reset();
  };

  return (
    <Card>
      <CardHeader
        title="Two-step sign-in"
        description="A code from your phone is needed after your password."
        aside={
          me.mfaEnabled ? (
            <Badge tone="success" dot>
              On
            </Badge>
          ) : (
            <Badge tone="warning" dot>
              Off
            </Badge>
          )
        }
      />
      {me.mfaEnabled ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <IconTile>
              <ShieldCheck />
            </IconTile>
            <div className="text-sm">
              <p className="font-medium">Authenticator app</p>
              <p className="text-hint">{remaining.data ? `${remaining.data.remaining} of 10 recovery codes left` : "Loading recovery codes…"}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => (resetFields(), setNewCodes(null), setCodesOpen(true))}>
              <KeyRound /> New recovery codes
            </Button>
            {!me.mfaRequired && (
              <Button variant="ghost" size="sm" onClick={() => (resetFields(), setDisableOpen(true))}>
                <ShieldOff /> Turn off
              </Button>
            )}
          </div>
          {me.mfaRequired && <p className="text-[13px] text-hint">Your role requires two-step sign-in, so it can't be turned off.</p>}
        </div>
      ) : setupOpen ? (
        <MfaSetup account={me.email} onDone={() => setSetupOpen(false)} />
      ) : (
        <Button variant="brand" onClick={() => setSetupOpen(true)}>
          <ShieldCheck /> Turn on two-step sign-in
        </Button>
      )}

      <ConfirmDialog
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        onConfirm={() => disable.mutate()}
        title="Turn off two-step sign-in?"
        description="Your account will only be protected by your password."
        confirmLabel="Turn off"
        tone="danger"
        loading={disable.isPending}
        error={errorText(disable.error)}
      >
        <Field label="Password">{(p) => <PasswordInput {...p} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />}</Field>
        <Field label="Code from your app">{(p) => <CodeInput {...p} value={code} onChange={setCode} />}</Field>
      </ConfirmDialog>

      <Dialog
        open={codesOpen}
        onClose={() => setCodesOpen(false)}
        title={newCodes ? "Your new recovery codes" : "Create new recovery codes"}
        description={newCodes ? "Your old codes no longer work. Save these somewhere safe." : "This replaces all your current recovery codes."}
        footer={
          newCodes ? (
            <Button onClick={() => setCodesOpen(false)}>Done</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setCodesOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => regenerate.mutate()} loading={regenerate.isPending} disabled={!password}>
                Create codes
              </Button>
            </>
          )
        }
      >
        {newCodes ? (
          <RecoveryCodes codes={newCodes} account={me.email} />
        ) : (
          <div className="flex flex-col gap-3">
            {regenerate.error && <p className="text-sm text-danger">{errorText(regenerate.error)}</p>}
            <Field label="Confirm with your password">
              {(p) => <PasswordInput {...p} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />}
            </Field>
          </div>
        )}
      </Dialog>
    </Card>
  );
}

function SessionsCard() {
  const toast = useToast();
  const signOut = useSignOut();
  const sessions = useQuery({ queryKey: ["auth", "sessions"], queryFn: () => api<SessionInfo[]>("/auth/sessions") });

  const revoke = useMutation({
    mutationFn: (id: string) => api(`/auth/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void sessions.refetch();
      toast("Signed out of that device");
    },
  });
  const revokeOthers = useMutation({
    mutationFn: () => api<{ revoked: number }>("/auth/sessions/revoke-others", { method: "POST" }),
    onSuccess: (res) => {
      void sessions.refetch();
      toast(res.revoked ? `Signed out of ${res.revoked} other device${res.revoked === 1 ? "" : "s"}` : "No other devices were signed in");
    },
  });

  const others = sessions.data?.filter((s) => !s.current).length ?? 0;

  return (
    <Card>
      <CardHeader
        title="Where you're signed in"
        description="Sessions end after 30 minutes without activity and 12 hours at most."
        aside={
          others > 0 && (
            <Button variant="secondary" size="sm" onClick={() => revokeOthers.mutate()} loading={revokeOthers.isPending}>
              Sign out others
            </Button>
          )
        }
      />
      {sessions.isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : (
        <ul className="-mx-2 divide-y divide-separator-subtle">
          {sessions.data?.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-2 py-3">
              <IconTile tone="neutral" size="sm">
                <Laptop />
              </IconTile>
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  {describeUserAgent(s.userAgent)}
                  {s.current && <Badge tone="brand">This device</Badge>}
                </p>
                <p className="truncate text-hint" title={`Signed in ${formatDateTime(s.createdAt)}`}>
                  {s.ip ?? "Unknown address"} · active {timeAgo(s.lastSeenAt).toLowerCase()}
                </p>
              </div>
              {s.current ? (
                <Button variant="ghost" size="sm" onClick={signOut}>
                  <LogOut /> Sign out
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => revoke.mutate(s.id)} disabled={revoke.isPending}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function AccountView() {
  const me = useMe();
  const toast = useToast();
  return (
    <>
      <PageHeader title="Account & security" subtitle={`${me.fullName} · ${me.email}`} />
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Your access" description="Set by your roles. Ask an owner if something is missing." />
            <div className="flex flex-wrap gap-2">
              {me.roles.map((r) => (
                <Badge key={r.id} tone={r.isOwner ? "ink" : "neutral"}>
                  {r.name}
                </Badge>
              ))}
            </div>
            <p className="mt-3 text-sm text-hint">{me.isOwner ? "Owners can do everything." : `${me.permissions.length} permissions`}</p>
          </Card>
          <Card>
            <CardHeader title="Change password" description="Changing it signs you out everywhere else." />
            <ChangePasswordForm me={me} onDone={() => toast("Password changed")} />
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <TwoStepCard />
          <SessionsCard />
        </div>
      </div>
    </>
  );
}
