"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { memberSchema, type MemberDetail } from "@gym/shared";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";

type FormState = { fullName: string; phone: string; gender: string; dateOfBirth: string; emergencyName: string; emergencyPhone: string; notes: string };

export function initialMemberForm(m?: MemberDetail): FormState {
  return {
    fullName: m?.fullName ?? "",
    phone: m?.phone ?? "",
    gender: m?.gender ?? "",
    dateOfBirth: m?.dateOfBirth ?? "",
    emergencyName: m?.emergencyName ?? "",
    emergencyPhone: m?.emergencyPhone ?? "",
    notes: m?.notes ?? "",
  };
}

export function useSaveMember(member: MemberDetail | undefined, onSaved: (m: MemberDetail) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: unknown) => (member ? api<MemberDetail>(`/members/${member.id}`, { method: "PATCH", body }) : api<MemberDetail>("/members", { method: "POST", body })),
    onSuccess: (saved) => {
      void client.invalidateQueries({ queryKey: ["members"] });
      onSaved(saved);
    },
  });
}

export function MemberForm({
  id,
  member,
  onSaved,
  disabled,
}: {
  id: string;
  member?: MemberDetail;
  onSaved: (m: MemberDetail) => void;
  disabled?: boolean;
}) {
  const [form, setForm] = useState(() => initialMemberForm(member));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSaveMember(member, onSaved);
  const set = (key: keyof FormState) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = memberSchema.safeParse({ ...form, gender: form.gender || null, dateOfBirth: form.dateOfBirth || null });
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
    setErrors({});
    save.mutate(parsed.data);
  };

  return (
    <form id={id} onSubmit={submit} noValidate>
      <fieldset disabled={disabled || save.isPending} className="flex flex-col gap-4">
        {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
        <Field label="Full name" required error={errors.fullName}>
          {(p) => <Input {...p} value={form.fullName} onChange={set("fullName")} autoFocus={!member} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" error={errors.phone}>{(p) => <Input {...p} type="tel" value={form.phone} onChange={set("phone")} placeholder="+251 9..." />}</Field>
          <Field label="Gender" error={errors.gender}>
            {(p) => (
              <Select {...p} value={form.gender} onChange={set("gender")}>
                <option value="">Not given</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </Select>
            )}
          </Field>
          <Field label="Date of birth" error={errors.dateOfBirth}>{(p) => <Input {...p} type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} />}</Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Emergency contact" error={errors.emergencyName}>{(p) => <Input {...p} value={form.emergencyName} onChange={set("emergencyName")} />}</Field>
          <Field label="Emergency phone" error={errors.emergencyPhone}>{(p) => <Input {...p} type="tel" value={form.emergencyPhone} onChange={set("emergencyPhone")} />}</Field>
        </div>
        <Field label="Notes" hint="Health notes or anything staff should know" error={errors.notes}>{(p) => <Textarea {...p} value={form.notes} onChange={set("notes")} />}</Field>
      </fieldset>
    </form>
  );
}
