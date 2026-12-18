"use client";

import { DEFAULT_SECURITY_SETTINGS, SECURITY_LIMITS, type SecuritySettings } from "@gym/shared";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, CardHeader, Skeleton } from "@/components/ui";
import { Field, Input, Toggle } from "@/components/ui/field";
import type { ApiError } from "@/lib/api";
import { useSaveSettings, useSettings } from "../use-settings";

type NumberKey = keyof typeof SECURITY_LIMITS;

const FIELDS: { key: NumberKey; label: string; unit: string; hint: string }[] = [
  { key: "passwordMinLength", label: "Minimum password length", unit: "characters", hint: "Applies the next time someone sets a password." },
  { key: "sessionIdleMinutes", label: "Sign out after inactivity", unit: "minutes", hint: "Applies to open sessions right away." },
  { key: "sessionMaxHours", label: "Longest session", unit: "hours", hint: "People sign in again after this, even if active." },
  { key: "lockoutThreshold", label: "Lock account after", unit: "failed attempts", hint: "Locks for 15 minutes, doubling each time, up to 24 hours." },
];

export function SecuritySettingsView() {
  const settings = useSettings();
  if (!settings.data) return <Skeleton className="h-96 rounded-2xl" />;
  return <SecurityForm initial={settings.data.security} />;
}

function SecurityForm({ initial }: { initial: SecuritySettings }) {
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.key, String(initial[f.key])])) as Record<NumberKey, string>);
  const [mfaForAll, setMfaForAll] = useState(initial.mfaForAll);
  const [mfaForAdmins, setMfaForAdmins] = useState(initial.mfaForAdmins);
  const save = useSaveSettings("security");
  const problem = (k: NumberKey) => {
    const n = Number(form[k]);
    const { min, max } = SECURITY_LIMITS[k];
    return Number.isInteger(n) && n >= min && n <= max ? undefined : `Between ${min} and ${max}`;
  };
  const invalid = FIELDS.some((f) => problem(f.key));

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader title="Security policy" description="You can make these stricter than the defaults, never weaker." />
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid) return;
            save.mutate({ ...Object.fromEntries(FIELDS.map((f) => [f.key, Number(form[f.key])])), mfaForAll, mfaForAdmins });
          }}
        >
          {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
          <div className="grid gap-5 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <Field key={f.key} label={f.label} hint={`${f.hint} Default ${DEFAULT_SECURITY_SETTINGS[f.key]}.`} error={problem(f.key)}>
                {(p) => (
                  <div className="flex items-center gap-2">
                    <Input {...p} type="number" inputMode="numeric" min={SECURITY_LIMITS[f.key].min} max={SECURITY_LIMITS[f.key].max} value={form[f.key]} onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))} className="w-24" />
                    <span className="text-sm text-hint">{f.unit}</span>
                  </div>
                )}
              </Field>
            ))}
          </div>
          <div className="flex flex-col gap-4 border-t border-separator pt-5">
            <Toggle
              checked={mfaForAdmins}
              onChange={setMfaForAdmins}
              label="Require two-step sign-in for admins"
              description="Anyone who can manage users, roles or settings, or see the audit log, must use an authenticator app. Recommended for the security audit."
            />
            <Toggle
              checked={mfaForAll}
              onChange={setMfaForAll}
              label="Require two-step sign-in for everyone"
              description="Staff without it will be asked to set it up before they can do anything else."
            />
          </div>
          {mfaForAdmins && !initial.mfaForAdmins && !mfaForAll && <Alert tone="warning">Admins without two-step sign-in will be stopped at their next page load until they set it up.</Alert>}
          {mfaForAll && !initial.mfaForAll && <Alert tone="warning">Everyone without two-step sign-in will be stopped at their next page load until they set it up. Make sure they have a phone with an authenticator app.</Alert>}
          <div>
            <Button type="submit" loading={save.isPending} disabled={invalid}>
              Save policy
            </Button>
          </div>
        </form>
      </Card>
      <Card className="h-fit">
        <CardHeader title="Always on" aside={<ShieldCheck className="size-5 text-brand-ink" />} />
        <ul className="flex list-disc flex-col gap-2 pl-4 text-sm text-hint">
          <li>Passwords need three character types and can&apos;t be common, personal or one of the last 5.</li>
          <li>Two-step sign-in is always required for user, role, settings and audit access.</li>
          <li>Passwords are hashed with Argon2id; sessions are revoked on sign-out.</li>
          <li>Every sign-in, failure and change is written to the tamper-evident audit log.</li>
        </ul>
      </Card>
    </div>
  );
}
