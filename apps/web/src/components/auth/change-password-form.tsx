"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { passwordProblems, type Me } from "@gym/shared";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { usePasswordMinLength } from "@/lib/app-settings";
import { ME_KEY } from "@/lib/session";
import { Button } from "../ui/button";
import { Alert } from "../ui/feedback";
import { Field } from "../ui/field";
import { PasswordChecklist, PasswordInput } from "./password-input";

export function ChangePasswordForm({ me, onDone, submitLabel = "Change password" }: { me: Pick<Me, "email" | "fullName">; onDone?: () => void; submitLabel?: string }) {
  const client = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);

  const mutation = useMutation({
    mutationFn: () => api<Me>("/auth/password", { method: "POST", body: { currentPassword: current, newPassword: next } }),
    onSuccess: (updated) => {
      client.setQueryData(ME_KEY, updated);
      setCurrent("");
      setNext("");
      setConfirm("");
      setTouched(false);
      onDone?.();
    },
  });

  const minLength = usePasswordMinLength();
  const weak = passwordProblems(next, me, minLength).length > 0;
  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!current || weak || next !== confirm) return;
    mutation.mutate();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {mutation.error && <Alert tone="danger">{mutation.error instanceof ApiError ? mutation.error.message : "Could not change the password."}</Alert>}
      <Field label="Current password" error={touched && !current ? "Enter your current password" : undefined}>
        {(p) => <PasswordInput {...p} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
      </Field>
      <Field label="New password" error={touched && weak ? "This password doesn't meet the rules below" : undefined}>
        {(p) => <PasswordInput {...p} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
      </Field>
      <PasswordChecklist password={next} context={me} />
      <Field label="Confirm new password" error={(touched || mismatch) && confirm !== next ? "Passwords don't match" : undefined}>
        {(p) => <PasswordInput {...p} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      </Field>
      <Button type="submit" loading={mutation.isPending} className="w-full sm:w-auto sm:self-start">
        {submitLabel}
      </Button>
    </form>
  );
}
