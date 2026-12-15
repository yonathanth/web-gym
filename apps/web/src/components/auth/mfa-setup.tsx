"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Me, MfaSetupResponse } from "@gym/shared";
import { Copy, Smartphone } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, type ApiError } from "@/lib/api";
import { ME_KEY } from "@/lib/session";
import { Button } from "../ui/button";
import { Alert } from "../ui/feedback";
import { Field } from "../ui/field";
import { useToast } from "../ui/toast";
import { CodeInput } from "./code-input";
import { RecoveryCodes } from "./recovery-codes";

export function MfaSetup({ account, onDone }: { account: string; onDone: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<{ recoveryCodes: string[]; me: Me } | null>(null);

  const setup = useMutation({ mutationFn: () => api<MfaSetupResponse>("/auth/mfa/setup", { method: "POST" }) });
  const enable = useMutation({
    mutationFn: () => api<{ recoveryCodes: string[]; me: Me }>("/auth/mfa/enable", { method: "POST", body: { code } }),
    onSuccess: setResult,
  });

  if (result) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success" title="Two-step sign-in is on">
          Save these recovery codes. Each one lets you sign in once if you lose your phone.
        </Alert>
        <RecoveryCodes codes={result.recoveryCodes} account={account} />
        <Button
          onClick={() => {
            client.setQueryData(ME_KEY, result.me);
            onDone();
          }}
          className="self-start"
        >
          I've saved my codes
        </Button>
      </div>
    );
  }

  if (!setup.data) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-[15px] text-hint">
          You'll need an authenticator app such as Google Authenticator, Microsoft Authenticator or Authy on your phone.
        </p>
        {setup.error && <Alert tone="danger">{(setup.error as ApiError).message}</Alert>}
        <Button onClick={() => setup.mutate()} loading={setup.isPending}>
          <Smartphone /> Set up authenticator app
        </Button>
      </div>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) enable.mutate();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <ol className="flex flex-col gap-4 text-[15px]">
        <li>
          <p className="font-medium">1. Scan this code with your authenticator app</p>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <img src={setup.data.qrDataUrl} alt="QR code for your authenticator app" width={180} height={180} className="rounded-xl border border-separator" />
            <div className="min-w-0">
              <p className="text-[13px] text-hint">Can't scan? Enter this key instead:</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="rounded-lg bg-pill px-2 py-1 font-mono text-[13px] break-all">{setup.data.secret.match(/.{1,4}/g)?.join(" ")}</code>
                <button
                  type="button"
                  aria-label="Copy key"
                  onClick={async () => {
                    await navigator.clipboard.writeText(setup.data!.secret);
                    toast("Key copied");
                  }}
                  className="grid size-8 place-items-center rounded-lg text-hint hover:bg-pill hover:text-text"
                >
                  <Copy className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </li>
        <li>
          <p className="font-medium">2. Enter the 6-digit code it shows</p>
          <div className="mt-2 max-w-48">
            <Field label="Code">{(p) => <CodeInput {...p} value={code} onChange={setCode} autoFocus />}</Field>
          </div>
        </li>
      </ol>
      {enable.error && <Alert tone="danger">{(enable.error as ApiError).message}</Alert>}
      <Button type="submit" loading={enable.isPending} disabled={code.length !== 6} className="self-start">
        Turn on two-step sign-in
      </Button>
    </form>
  );
}
