"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lineAmounts, productSchema, UNITS, type CategorySummary, type ProductSummary } from "@gym/shared";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Toggle } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { useDefaultVatBp } from "@/lib/app-settings";
import { birrInput, money, parseBirr } from "@/lib/money";

type FormState = {
  name: string;
  sku: string;
  barcode: string;
  categoryId: string;
  unit: string;
  price: string;
  vat: string;
  excise: string;
  hsCode: string;
  priceIncludesTax: boolean;
  trackStock: boolean;
  reorderLevel: string;
};

function initial(defaultVatBp: number, p?: ProductSummary): FormState {
  return {
    name: p?.name ?? "",
    sku: p?.sku ?? "",
    barcode: p?.barcode ?? "",
    categoryId: p?.category?.id ?? "",
    unit: p?.unit ?? "pcs",
    price: birrInput(p?.sellPrice),
    vat: String((p?.taxRateBp ?? defaultVatBp) / 100),
    excise: p?.exciseRateBp ? String(p.exciseRateBp / 100) : "",
    hsCode: p?.hsCode ?? "",
    priceIncludesTax: p?.priceIncludesTax ?? true,
    trackStock: p?.trackStock ?? true,
    reorderLevel: String(p?.reorderLevel ?? 0),
  };
}

export function ProductForm({ product, readOnly }: { product?: ProductSummary; readOnly?: boolean }) {
  const router = useRouter();
  const client = useQueryClient();
  const toast = useToast();
  const defaultVatBp = useDefaultVatBp();
  const [form, setForm] = useState<FormState>(() => initial(defaultVatBp, product));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const categories = useQuery({ queryKey: ["catalog", "categories"], queryFn: () => api<CategorySummary[]>("/catalog/categories") });
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = useMutation({
    mutationFn: (body: unknown) =>
      product ? api<ProductSummary>(`/catalog/products/${product.id}`, { method: "PATCH", body }) : api<ProductSummary>("/catalog/products", { method: "POST", body }),
    onSuccess: (saved) => {
      void client.invalidateQueries({ queryKey: ["catalog"] });
      void client.invalidateQueries({ queryKey: ["inventory"] });
      toast(product ? "Product saved" : "Product created");
      if (!product) router.replace(`/inventory/products/${saved.id}`);
    },
  });

  const price = parseBirr(form.price);
  const vatBp = Math.round(Number(form.vat) * 100);
  const exciseBp = Math.round(Number(form.excise || 0) * 100);
  const preview = price !== null && Number.isFinite(vatBp) && Number.isFinite(exciseBp) ? lineAmounts(price, vatBp, form.priceIncludesTax, exciseBp) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const issues: Record<string, string> = {};
    if (price === null) issues.price = "Enter a price like 45 or 45.50";
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(form.vat)) issues.vat = "Enter a VAT rate like 15";
    const parsed = productSchema.safeParse({
      name: form.name,
      sku: form.sku,
      barcode: form.barcode,
      categoryId: form.categoryId || null,
      unit: form.unit,
      sellPrice: price ?? 0,
      taxRateBp: vatBp,
      exciseRateBp: exciseBp,
      hsCode: form.hsCode,
      priceIncludesTax: form.priceIncludesTax,
      trackStock: form.trackStock,
      reorderLevel: Number(form.reorderLevel || 0),
    });
    if (!parsed.success) for (const i of parsed.error.issues) issues[String(i.path[0])] ??= i.message;
    setErrors(issues);
    if (Object.keys(issues).length || !parsed.success) return;
    save.mutate(parsed.data);
  };

  return (
    <form onSubmit={submit} noValidate>
      <Card>
        <CardHeader title={product ? "Details" : "Product details"} />
        <fieldset disabled={readOnly} className="flex flex-col gap-4">
          {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
          <Field label="Name" required error={errors.name}>
            {(p) => <Input {...p} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Water 500ml" autoFocus={!product} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="SKU" error={errors.sku} hint={product ? undefined : "Leave empty to generate one"}>
              {(p) => <Input {...p} value={form.sku} onChange={(e) => set("sku", e.target.value.toUpperCase())} className="font-mono" />}
            </Field>
            <Field label="Barcode" error={errors.barcode}>
              {(p) => <Input {...p} value={form.barcode} inputMode="numeric" onChange={(e) => set("barcode", e.target.value.replace(/\D/g, ""))} className="font-mono" />}
            </Field>
            <Field label="Category" error={errors.categoryId}>
              {(p) => (
                <Select {...p} value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                  <option value="">No category</option>
                  {categories.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Unit">
              {(p) => (
                <Select {...p} value={form.unit} onChange={(e) => set("unit", e.target.value)}>
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Selling price" required error={errors.price ?? errors.sellPrice}>
              {(p) => <MoneyInput {...p} value={form.price} onChange={(v) => set("price", v)} />}
            </Field>
            <Field label="VAT %" error={errors.vat ?? errors.taxRateBp}>
              {(p) => <Input {...p} inputMode="decimal" value={form.vat} onChange={(e) => set("vat", e.target.value.replace(/[^\d.]/g, ""))} className="tabular" />}
            </Field>
            <Field label="Excise %" error={errors.exciseRateBp} hint="Leave empty if there is none">
              {(p) => <Input {...p} inputMode="decimal" value={form.excise} onChange={(e) => set("excise", e.target.value.replace(/[^\d.]/g, ""))} className="tabular" />}
            </Field>
            <Field label="HS code" error={errors.hsCode} hint="Customs code, printed on fiscal invoices">
              {(p) => <Input {...p} value={form.hsCode} onChange={(e) => set("hsCode", e.target.value)} className="font-mono" />}
            </Field>
          </div>
          <Toggle checked={form.priceIncludesTax} onChange={(v) => set("priceIncludesTax", v)} label="Price includes tax" description="Most shelf prices in Ethiopia already include VAT and any excise." />
          {preview && vatBp + exciseBp > 0 && (
            <p className="rounded-xl bg-neutral-50 px-3 py-2 text-[13px] text-hint">
              Customer pays <span className="font-medium text-text">{money(preview.total)}</span> · before VAT {money(preview.net)} · VAT {money(preview.tax)}
              {preview.excise > 0 && <> · excise {money(preview.excise)}</>}
            </p>
          )}

          <div className="h-px bg-separator" />
          <Toggle checked={form.trackStock} onChange={(v) => set("trackStock", v)} label="Track stock" description="Count units in and out. Turn off for services like locker rental." />
          {form.trackStock && (
            <div className="max-w-48">
              <Field label="Reorder level" hint="Flag as low at or below this" error={errors.reorderLevel}>
                {(p) => <Input {...p} inputMode="numeric" value={form.reorderLevel} onChange={(e) => set("reorderLevel", e.target.value.replace(/\D/g, ""))} className="tabular" />}
              </Field>
            </div>
          )}
          {!readOnly && (
            <Button type="submit" loading={save.isPending} className="self-start">
              {product ? "Save changes" : "Create product"}
            </Button>
          )}
        </fieldset>
      </Card>
    </form>
  );
}
