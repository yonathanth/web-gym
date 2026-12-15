"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LoginResponse } from "@gym/shared";
import { ArrowLeft, KeyRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CodeInput } from "@/components/auth/code-input";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";
import { ME_KEY } from "@/lib/session";

function safeNext(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/login") ? value : "/";
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const [step, setStep] = useState<"password" | "mfa">("password");
  const [useRecovery, setUseRecovery] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  const finish = (res: LoginResponse) => {
    if (res.status === "mfa_required") {
      setStep("mfa");
      setPassword("");
      return;
    }
    client.setQueryData(ME_KEY, res.me);
    router.replace(safeNext(params.get("next")));
  };

  const login = useMutation({
    mutationFn: () => api<LoginResponse>("/auth/login", { method: "POST", body: { email, password } }),
    onSuccess: finish,
  });

  const verify = useMutation({
    mutationFn: () => api<LoginResponse>("/auth/mfa/verify", { method: "POST", body: useRecovery ? { recoveryCode } : { code } }),
    onSuccess: finish,
    onError: (error) => {
      if (error instanceof ApiError && error.code === "mfa_expired") setStep("password");
    },
  });

  const error = (step === "password" ? login.error : verify.error) as ApiError | null;
  const expired = login.error === null && verify.error instanceof ApiError && verify.error.code === "mfa_expired";

  if (step === "mfa") {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      if (useRecovery ? recoveryCode.trim() : code.length === 6) verify.mutate();
    };
    return (
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-xl border border-separator bg-neutral-50 px-4 py-3">
          <KeyRound className="size-5 shrink-0 text-brand-ink" />
          <p className="text-sm text-hint">
            {useRecovery ? "Enter one of the recovery codes you saved when you set up two-step sign-in." : "Open your authenticator app and enter the 6-digit code."}
          </p>
        </div>
        {error && <Alert tone="danger">{error.message}</Alert>}
        {useRecovery ? (
          <Field label="Recovery code">
            {(p) => <Input {...p} value={recoveryCode} onChange={(e) => setRecoveryCode(e.target.value)} placeholder="ABCDE-12345" autoComplete="off" autoFocus className="font-mono uppercase" />}
          </Field>
        ) : (
          <Field label="Authentication code">{(p) => <CodeInput {...p} value={code} onChange={setCode} autoFocus />}</Field>
        )}
        <Button type="submit" size="lg" loading={verify.isPending}>
          Verify and sign in
        </Button>
        <div className="flex items-center justify-between text-sm">
          <button type="button" onClick={() => setStep("password")} className="inline-flex items-center gap-1 text-hint hover:text-text">
            <ArrowLeft className="size-4" /> Back
          </button>
          <button
            type="button"
            onClick={() => {
              setUseRecovery((v) => !v);
              verify.reset();
            }}
            className="font-medium text-brand-ink hover:underline"
          >
            {useRecovery ? "Use authenticator code" : "Use a recovery code"}
          </button>
        </div>
      </form>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (email && password) login.mutate();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {expired && <Alert tone="warning">Your sign-in attempt expired. Enter your password again.</Alert>}
      {error && <Alert tone="danger">{error.message}</Alert>}
      <Field label="Email">
        {(p) => <Input {...p} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />}
      </Field>
      <Field label="Password">
        {(p) => <PasswordInput {...p} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
      </Field>
      <Button type="submit" size="lg" loading={login.isPending} disabled={!email || !password}>
        Sign in
      </Button>
      <p className="text-center text-[13px] text-hint">Forgot your password? Ask a manager to reset it.</p>
    </form>
  );
}
