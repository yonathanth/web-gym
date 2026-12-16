"use client";

import { businessSettingsSchema, receiptSettingsSchema, type AllSettings } from "@gym/shared";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, CardHeader, Skeleton } from "@/components/ui";
import { Field, Input, Textarea, Toggle } from "@/components/ui/field";
import type { ApiError } from "@/lib/api";
import { useSaveSettings, useSettings } from "./use-settings";

type Text = Record<"name" | "legalName" | "tin" | "vatNumber" | "address" | "phone" | "email", string>;

export function BusinessSettingsView() {
  const settings = useSettings();
  if (!settings.data) return <Skeleton className="h-96 rounded-2xl" />;
  return <BusinessForm initial={settings.data} />;
}

function BusinessForm({ initial }: { initial: AllSettings }) {
  const b = initial.business;
  const [form, setForm] = useState<Text>({
    name: b.name,
    legalName: b.legalName ?? "",
    tin: b.tin ?? "",
    vatNumber: b.vatNumber ?? "",
    address: b.address ?? "",
    phone: b.phone ?? "",
    email: b.email ?? "",
  });
  const [receipt, setReceipt] = useState(initial.receipt);
  const [errors, setErrors] = useState<Partial<Record<keyof Text | "footer", string>>>({});
  const saveBusiness = useSaveSettings("business", { refresh: true });
  const saveReceipt = useSaveSettings("receipt");
  const set = (k: keyof Text) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const business = businessSettingsSchema.safeParse(form);
    const rec = receiptSettingsSchema.safeParse(receipt);
    const next: typeof errors = {};
    for (const issue of [...(business.error?.issues ?? []), ...(rec.error?.issues ?? [])]) next[issue.path[0] as keyof typeof errors] ??= issue.message;
    setErrors(next);
    if (!business.success || !rec.success) return;
    await saveBusiness.mutateAsync(business.data);
    await saveReceipt.mutateAsync(rec.data);
  };
  const error = saveBusiness.error ?? saveReceipt.error;
  const field = (k: keyof Text, label: string, hint?: string, props: Record<string, string> = {}) => (
    <Field label={label} hint={hint} error={errors[k]} required={k === "name"}>
      {(p) => <Input {...p} {...props} value={form[k]} onChange={set(k)} />}
    </Field>
  );

  return (
    <form onSubmit={submit} className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        {error && <Alert tone="danger">{(error as ApiError).message}</Alert>}
        <Card>
          <CardHeader title="Business" description="Shown in the app and printed on receipts." />
          <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Display name", "Short name in the sidebar and on receipts")}
            {field("legalName", "Registered name", "As on the trade licence")}
            {field("tin", "TIN", "10 digits", { inputMode: "numeric", maxLength: "10" })}
            {field("vatNumber", "VAT registration number")}
            {field("phone", "Phone", undefined, { inputMode: "tel" })}
            {field("email", "Email", undefined, { type: "email" })}
            <div className="sm:col-span-2">
              <Field label="Address" error={errors.address}>
                {(p) => <Textarea {...p} value={form.address} onChange={set("address")} className="min-h-16" />}
              </Field>
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Receipt" />
          <div className="flex flex-col gap-4">
            <Field label="Footer" hint="Up to 300 characters, for example opening hours or a thank-you line" error={errors.footer}>
              {(p) => <Textarea {...p} maxLength={300} value={receipt.footer} onChange={(e) => setReceipt((r) => ({ ...r, footer: e.target.value }))} />}
            </Field>
            <Toggle checked={receipt.showTin} onChange={(v) => setReceipt((r) => ({ ...r, showTin: v }))} label="Print TIN and VAT number" description="Recommended once they are filled in." />
          </div>
        </Card>
        <div>
          <Button type="submit" loading={saveBusiness.isPending || saveReceipt.isPending}>
            Save changes
          </Button>
        </div>
      </div>

      <Card className="h-fit">
        <CardHeader title="Receipt preview" />
        <div className="mx-auto w-[72mm] border border-dashed border-separator bg-white p-3 text-center font-mono text-[11px] leading-relaxed text-black">
          <p className="text-sm font-bold">{form.name || "Business name"}</p>
          {form.legalName && <p>{form.legalName}</p>}
          {form.address && <p className="whitespace-pre-line">{form.address}</p>}
          {form.phone && <p>Tel {form.phone}</p>}
          {receipt.showTin && form.tin && <p>TIN {form.tin}</p>}
          {receipt.showTin && form.vatNumber && <p>VAT reg. {form.vatNumber}</p>}
          <p className="my-2 border-y border-dashed border-black py-2 text-left">1 x Water 500ml ........ 23.00</p>
          <p className="font-bold">NOT A FISCAL RECEIPT</p>
          {receipt.footer && <p className="whitespace-pre-line">{receipt.footer}</p>}
        </div>
      </Card>
    </form>
  );
}
