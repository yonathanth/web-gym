"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { receiptSchema, type ProductSummary, type ReceiptDetail, type SupplierSummary } from "@gym/shared";
import { ArrowLeft, Trash2, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ProductPicker, useActiveProducts } from "../inventory-ui";
import { Button, Card, CardHeader, EmptyState, IconButton, PageHeader } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { birrInput, money, parseBirr } from "@/lib/money";

type Line = { product: ProductSummary; quantity: string; unitCost: string };

export function ReceiveForm() {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const toast = useToast();
  const products = useActiveProducts();
  const suppliers = useQuery({ queryKey: ["catalog", "suppliers"], queryFn: () => api<SupplierSummary[]>("/catalog/suppliers") });
  const [supplierId, setSupplierId] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const prefilled = useRef(false);

  const add = (product: ProductSummary) =>
    setLines((ls) => (ls.some((l) => l.product.id === product.id) ? ls : [...ls, { product, quantity: "1", unitCost: birrInput(product.avgCost || null) }]));

  useEffect(() => {
    const id = params.get("product");
    const match = products.data?.find((p) => p.id === id);
    if (!prefilled.current && match) {
      prefilled.current = true;
      add(match);
    }
  }, [params, products.data]);

  const update = (id: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.product.id === id ? { ...l, ...patch } : l)));

  const receive = useMutation({
    mutationFn: (body: unknown) => api<ReceiptDetail>("/inventory/receipts", { method: "POST", body }),
    onSuccess: (r) => {
      void client.invalidateQueries({ queryKey: ["catalog"] });
      void client.invalidateQueries({ queryKey: ["inventory"] });
      toast(`${r.number} saved`);
      router.replace(`/inventory/receipts/${r.id}`);
    },
  });

  const parsedLines = lines.map((l) => ({ productId: l.product.id, quantity: Number(l.quantity), unitCost: parseBirr(l.unitCost) }));
  const total = parsedLines.reduce((sum, l) => sum + (l.unitCost ?? 0) * (l.quantity || 0), 0);

  const submit = () => {
    if (parsedLines.some((l) => l.unitCost === null)) return setError("Enter a unit cost for every line.");
    const parsed = receiptSchema.safeParse({ supplierId: supplierId || null, reference, note, lines: parsedLines });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the form");
    setError(null);
    receive.mutate(parsed.data);
  };

  return (
    <>
      <Link href="/inventory" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Inventory
      </Link>
      <PageHeader title="Receive stock" subtitle="Record goods delivered by a supplier. Costs update the average cost of each product." />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="min-w-0">
          <CardHeader title="Items received" />
          <ProductPicker onPick={add} exclude={lines.map((l) => l.product.id)} />
          {!lines.length ? (
            <div className="mt-4">
              <EmptyState icon={<Truck />} title="No items yet" body="Search for each product on the delivery note and add it." />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs font-semibold tracking-wide text-hint uppercase">
                  <tr>
                    <th className="pb-2">Product</th>
                    <th className="w-28 pb-2">Quantity</th>
                    <th className="w-40 pb-2">Unit cost</th>
                    <th className="w-32 pb-2 text-right">Line total</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-separator-subtle">
                  {lines.map((l) => {
                    const cost = parseBirr(l.unitCost);
                    return (
                      <tr key={l.product.id}>
                        <td className="py-2 pr-3">
                          <p className="font-medium">{l.product.name}</p>
                          <p className="text-xs text-hint">
                            {l.product.onHand} {l.product.unit} in stock · avg {money(l.product.avgCost ?? 0)}
                          </p>
                        </td>
                        <td className="py-2 pr-3">
                          <Input aria-label="Quantity" inputMode="numeric" value={l.quantity} onChange={(e) => update(l.product.id, { quantity: e.target.value.replace(/\D/g, "") })} className="tabular h-10" />
                        </td>
                        <td className="py-2 pr-3">
                          <MoneyInput aria-label="Unit cost" value={l.unitCost} onChange={(v) => update(l.product.id, { unitCost: v })} className="h-10" />
                        </td>
                        <td className="tabular py-2 text-right font-medium">{cost !== null ? money(cost * (Number(l.quantity) || 0)) : "—"}</td>
                        <td className="py-2 pl-2">
                          <IconButton label={`Remove ${l.product.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.product.id !== l.product.id))}>
                            <Trash2 />
                          </IconButton>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Delivery" />
            <div className="flex flex-col gap-4">
              <Field label="Supplier" hint={<Link href="/inventory/suppliers" className="text-brand-ink hover:underline">Manage suppliers</Link>}>
                {(p) => (
                  <Select {...p} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">No supplier</option>
                    {suppliers.data?.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Supplier invoice or delivery note no.">{(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>
              <Field label="Note">{(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
            </div>
          </Card>
          <Card>
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-hint">
                {lines.length} item{lines.length === 1 ? "" : "s"}
              </span>
              <span className="tabular text-2xl font-bold tracking-tight">{money(total)}</span>
            </div>
            {(error || receive.error) && (
              <div className="mt-3">
                <Alert tone="danger">{error ?? (receive.error as ApiError).message}</Alert>
              </div>
            )}
            <Button size="lg" className="mt-4 w-full" onClick={submit} loading={receive.isPending} disabled={!lines.length}>
              Save receipt
            </Button>
            <p className="mt-2 text-center text-xs text-hint">Receipts can't be edited. Fix mistakes with a stock adjustment.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
