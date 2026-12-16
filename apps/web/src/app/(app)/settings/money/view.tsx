"use client";

import type { AllSettings } from "@gym/shared";
import { useState } from "react";
import { Alert, Button, Card, CardHeader, Skeleton } from "@/components/ui";
import { Field, Input } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import type { ApiError } from "@/lib/api";
import { birrInput, parseBirr } from "@/lib/money";
import { useSaveSettings, useSettings } from "../use-settings";

export function MoneySettingsView() {
  const settings = useSettings();
  if (!settings.data) return <Skeleton className="h-72 rounded-2xl" />;
  return <MoneyForm initial={settings.data.money} />;
}

function MoneyForm({ initial }: { initial: AllSettings["money"] }) {
  const [vat, setVat] = useState(String(initial.defaultVatBp / 100));
  const [threshold, setThreshold] = useState(birrInput(initial.approvalThreshold));
  const save = useSaveSettings("money");
  const vatBp = Math.round(Number(vat) * 100);
  const vatOk = vat.trim() !== "" && Number.isFinite(vatBp) && vatBp >= 0 && vatBp <= 5000;
  const amount = parseBirr(threshold);

  return (
    <Card className="max-w-2xl">
      <CardHeader title="VAT and approvals" />
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (vatOk && amount !== null) save.mutate({ defaultVatBp: vatBp, approvalThreshold: amount });
        }}
      >
        {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
        <Field label="Default VAT rate (%)" hint="Filled in for new products, plans and day passes. Existing items and past sales keep their own rate." error={vatOk ? undefined : "Enter a rate between 0 and 50"}>
          {(p) => <Input {...p} inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} className="w-32" />}
        </Field>
        <Field
          label="Second approval above"
          hint="Refunds and voids larger than this need another person with approval rights to sign in on the same screen. 0 means every refund needs approval."
          error={amount === null ? "Enter an amount" : undefined}
        >
          {(p) => <MoneyInput {...p} value={threshold} onChange={setThreshold} className="w-48" />}
        </Field>
        <div>
          <Button type="submit" loading={save.isPending} disabled={!vatOk || amount === null}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}
