"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ProductSummary } from "@gym/shared";
import { Archive, ArchiveRestore, ArrowLeft, SlidersHorizontal, Truck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EntityActivity } from "../../../audit/entity-activity";
import { AdjustDialog } from "../../adjust-dialog";
import { StockBadge } from "../../inventory-ui";
import { MovementTable } from "../../movement-table";
import { ProductForm } from "../product-form";
import { Badge, Button, ButtonLink, Card, CardHeader, PageHeader, Skeleton } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

function Figure({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div>
      <p className="text-sm text-hint">{label}</p>
      <p className="tabular mt-0.5 text-xl font-bold tracking-tight">{value}</p>
      {hint && <p className="text-xs text-hint">{hint}</p>}
    </div>
  );
}

export function ProductDetail({ id }: { id: string }) {
  const can = useCan();
  const client = useQueryClient();
  const toast = useToast();
  const [adjusting, setAdjusting] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const product = useQuery({ queryKey: ["catalog", "product", id], queryFn: () => api<ProductSummary>(`/catalog/products/${id}`) });

  const archive = useMutation({
    mutationFn: (archived: boolean) => api<ProductSummary>(`/catalog/products/${id}/${archived ? "archive" : "restore"}`, { method: "POST" }),
    onSuccess: (p) => {
      void client.invalidateQueries({ queryKey: ["catalog"] });
      void client.invalidateQueries({ queryKey: ["inventory"] });
      setArchiving(false);
      toast(p.archived ? "Product archived" : "Product restored");
    },
  });

  if (product.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!product.data) {
    return <EmptyState title="Product not found" body={(product.error as ApiError | null)?.message} action={<Link href="/inventory" className="text-sm font-medium text-brand-ink">Back to inventory</Link>} />;
  }
  const p = product.data;
  const netPrice = p.priceIncludesTax ? Math.round((p.sellPrice * 10_000) / (10_000 + p.taxRateBp)) : p.sellPrice;
  const margin = netPrice - (p.avgCost ?? 0);

  return (
    <>
      <Link href="/inventory" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Inventory
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {p.name}
            {p.archived ? <Badge>Archived</Badge> : <StockBadge status={p.stockStatus} />}
          </span>
        }
        subtitle={<span className="font-mono">{p.sku}</span>}
        actions={
          <>
            {can("catalog.manage") && (
              <Button variant="ghost" onClick={() => (p.archived ? archive.mutate(false) : setArchiving(true))} loading={archive.isPending && !archiving}>
                {p.archived ? <ArchiveRestore /> : <Archive />} {p.archived ? "Restore" : "Archive"}
              </Button>
            )}
            {p.trackStock && !p.archived && can("inventory.adjust") && (
              <Button variant="secondary" onClick={() => setAdjusting(true)}>
                <SlidersHorizontal /> Adjust stock
              </Button>
            )}
            {p.trackStock && !p.archived && can("inventory.receive") && (
              <ButtonLink href={`/inventory/receive?product=${p.id}`} variant="brand">
                <Truck /> Receive
              </ButtonLink>
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          {p.trackStock && can("inventory.view") && (
            <Card>
              <CardHeader title="Stock" />
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
                <Figure label="On hand" value={`${p.onHand} ${p.unit}`} hint={`Reorder at ${p.reorderLevel}`} />
                <Figure label="Average cost" value={money(p.avgCost ?? 0)} />
                <Figure label="Stock value" value={money(p.stockValue ?? 0)} />
                <Figure
                  label="Margin per unit"
                  value={p.avgCost ? money(margin) : "—"}
                  hint={p.avgCost && netPrice ? `${Math.round((margin / netPrice) * 100)}% of the price before VAT` : undefined}
                />
              </div>
            </Card>
          )}
          {p.trackStock && can("inventory.view") && (
            <section>
              <h2 className="mb-3 text-[15px] font-semibold">Stock history</h2>
              <MovementTable filters={{ productId: p.id }} showProduct={false} />
            </section>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <ProductForm key={p.updatedAt} product={p} readOnly={!can("catalog.manage") || p.archived} />
          <EntityActivity entityType="product" entityId={p.id} />
        </div>
      </div>

      {adjusting && <AdjustDialog product={p} open onClose={() => setAdjusting(false)} />}
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        onConfirm={() => archive.mutate(true)}
        title={`Archive ${p.name}?`}
        description={p.onHand > 0 ? `It still has ${p.onHand} ${p.unit} in stock. It will be hidden from sale and receiving, but its history and stock stay.` : "It will be hidden from sale and receiving. Its history stays and you can restore it."}
        confirmLabel="Archive"
        tone="danger"
        loading={archive.isPending}
        error={archive.error instanceof ApiError ? archive.error.message : null}
      />
    </>
  );
}
