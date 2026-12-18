"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { stockCountSchema, type CategorySummary } from "@gym/shared";
import { ClipboardCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Quantity, useActiveProducts } from "../inventory-ui";
import { Button, Card, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { money } from "@/lib/money";

export function CountView() {
  const client = useQueryClient();
  const toast = useToast();
  const products = useActiveProducts();
  const categories = useQuery({ queryKey: ["catalog", "categories"], queryFn: () => api<CategorySummary[]>("/catalog/categories") });
  const [categoryId, setCategoryId] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);

  const tracked = useMemo(() => (products.data ?? []).filter((p) => p.trackStock && (!categoryId || p.category?.id === categoryId)), [products.data, categoryId]);
  const entered = tracked.filter((p) => counts[p.id] !== undefined && counts[p.id] !== "");
  const differences = entered
    .map((p) => ({ product: p, diff: Number(counts[p.id]) - p.onHand }))
    .filter((d) => d.diff !== 0);
  const valueImpact = differences.reduce((sum, d) => sum + d.diff * (d.product.avgCost ?? 0), 0);

  const save = useMutation({
    mutationFn: (body: unknown) => api<{ adjusted: number; unchanged: number; valueChange: number }>("/inventory/counts", { method: "POST", body }),
    onSuccess: (res) => {
      void client.invalidateQueries({ queryKey: ["catalog"] });
      void client.invalidateQueries({ queryKey: ["inventory"] });
      setConfirming(false);
      setCounts({});
      setNote("");
      toast(res.adjusted ? `${res.adjusted} product${res.adjusted === 1 ? "" : "s"} corrected` : "Everything matched");
    },
  });

  const submit = () => {
    const parsed = stockCountSchema.safeParse({ note, lines: entered.map((p) => ({ productId: p.id, counted: Number(counts[p.id]) })) });
    if (parsed.success) save.mutate(parsed.data);
  };

  return (
    <>
      <PageHeader
        title="Stock count"
        subtitle="Count what's on the shelf. Differences become corrections, recorded with your name."
        actions={
          <Button onClick={() => setConfirming(true)} disabled={!entered.length}>
            <ClipboardCheck /> Review {entered.length ? `${entered.length} counted` : "count"}
          </Button>
        }
      />
      <div className="mb-4 w-56">
        <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {products.isLoading ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : !tracked.length ? (
        <EmptyState icon={<ClipboardCheck />} title="No stock-tracked products to count" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Product</Th>
              <Th className="text-right">System says</Th>
              <Th className="w-36">Counted</Th>
              <Th className="text-right">Difference</Th>
            </tr>
          </THead>
          <TBody>
            {tracked.map((p) => {
              const value = counts[p.id] ?? "";
              const diff = value === "" ? null : Number(value) - p.onHand;
              return (
                <Tr key={p.id}>
                  <Td>
                    <p className="font-medium">{p.name}</p>
                    <p className="font-mono text-xs text-hint">{p.sku}</p>
                  </Td>
                  <Td className="tabular text-right">
                    {p.onHand} <span className="text-xs text-hint">{p.unit}</span>
                  </Td>
                  <Td>
                    <Input
                      aria-label={`Counted ${p.name}`}
                      inputMode="numeric"
                      value={value}
                      onChange={(e) => setCounts((c) => ({ ...c, [p.id]: e.target.value.replace(/\D/g, "") }))}
                      className="tabular h-10"
                      placeholder="—"
                    />
                  </Td>
                  <Td className="text-right">{diff === null ? <span className="text-hint">—</span> : <Quantity value={diff} />}</Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={submit}
        title="Save this count?"
        description={`${entered.length} counted, ${differences.length} with differences.`}
        confirmLabel={differences.length ? "Save corrections" : "Save count"}
        loading={save.isPending}
        error={save.error instanceof ApiError ? save.error.message : null}
      >
        {differences.length > 0 && (
          <Card className="p-3">
            <ul className="flex flex-col gap-1.5 text-sm">
              {differences.map((d) => (
                <li key={d.product.id} className="flex justify-between gap-3">
                  <span className="truncate">{d.product.name}</span>
                  <Quantity value={d.diff} unit={d.product.unit} />
                </li>
              ))}
            </ul>
            <p className="mt-3 border-t border-separator pt-2 text-sm">
              Value change about <span className={valueImpact < 0 ? "font-semibold text-danger" : "font-semibold"}>{money(valueImpact)}</span>
            </p>
          </Card>
        )}
        {differences.some((d) => Math.abs(d.diff) >= 10) && <Alert tone="warning">Some differences are large. Recount those before saving.</Alert>}
        <Field label="Note">{(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. End of month count" />}</Field>
      </ConfirmDialog>
    </>
  );
}
