"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { CategorySummary, InventorySummary, ProductSummary } from "@gym/shared";
import { AlertTriangle, Boxes, ChevronRight, PackageX, Plus, Search, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { ButtonLink, Chip, EmptyState, PageHeader, Skeleton, StatCard, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { Input, Select } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";
import { StockBadge } from "./inventory-ui";

const STOCK_FILTERS = [
  { value: "", label: "All" },
  { value: "low", label: "Low or out" },
  { value: "out", label: "Out of stock" },
  { value: "archived", label: "Archived" },
] as const;

type StockFilter = (typeof STOCK_FILTERS)[number]["value"];

function Summary() {
  const summary = useQuery({ queryKey: ["inventory", "summary"], queryFn: () => api<InventorySummary>("/inventory/summary") });
  if (!summary.data) return <Skeleton className="mb-6 h-28 rounded-2xl" />;
  const s = summary.data;
  return (
    <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Stock value at cost" value={money(s.stockValue)} hint={`${s.unitsOnHand.toLocaleString()} units on hand`} icon={<Wallet />} />
      <StatCard label="Tracked products" value={s.productCount} icon={<Boxes />} />
      <StatCard label="Low stock" value={s.lowStock} hint="At or below reorder level" icon={<AlertTriangle />} />
      <StatCard label="Out of stock" value={s.outOfStock} icon={<PackageX />} />
    </div>
  );
}

export function ProductsView() {
  const can = useCan();
  const costs = can("inventory.view");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StockFilter>("");
  const [categoryId, setCategoryId] = useState("");
  const deferred = useDeferredValue(search.trim());

  const categories = useQuery({ queryKey: ["catalog", "categories"], queryFn: () => api<CategorySummary[]>("/catalog/categories") });
  const params = new URLSearchParams();
  if (deferred) params.set("search", deferred);
  if (categoryId) params.set("categoryId", categoryId);
  if (filter === "archived") params.set("status", "archived");
  else if (filter) params.set("stock", filter);
  const products = useQuery({
    queryKey: ["catalog", "products", { search: deferred, filter, categoryId }],
    queryFn: () => api<ProductSummary[]>(`/catalog/products?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle="Products you sell, what's in stock, and what it's worth."
        actions={
          <>
            {can("inventory.receive") && (
              <ButtonLink href="/inventory/receive" variant="secondary">
                <Truck /> Receive stock
              </ButtonLink>
            )}
            {can("catalog.manage") && (
              <ButtonLink href="/inventory/products/new" variant="brand">
                <Plus /> New product
              </ButtonLink>
            )}
          </>
        }
      />

      {can("inventory.view") && <Summary />}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, SKU or barcode" className="pl-10" />
        </div>
        <div className="w-48">
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-wrap gap-2">
          {STOCK_FILTERS.map((f) => (
            <Chip key={f.value} selected={filter === f.value} onClick={() => setFilter(f.value)}>
              {f.label}
            </Chip>
          ))}
        </div>
      </div>

      {products.isLoading ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : products.error ? (
        <Alert tone="danger">{(products.error as ApiError).message}</Alert>
      ) : !products.data?.length ? (
        <EmptyState
          icon={<Boxes />}
          title={deferred || filter || categoryId ? "No products match" : "No products yet"}
          body={deferred || filter || categoryId ? undefined : "Add the soaps, drinks and other items you sell."}
          action={
            !deferred && !filter && !categoryId && can("catalog.manage") ? (
              <ButtonLink href="/inventory/products/new" variant="brand">
                <Plus /> New product
              </ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Product</Th>
              <Th>Category</Th>
              <Th className="text-right">Price</Th>
              <Th className="text-right">On hand</Th>
              {costs && <Th className="text-right">Avg cost</Th>}
              {costs && <Th className="text-right">Value</Th>}
              <Th>Status</Th>
              <Th className="w-8" />
            </tr>
          </THead>
          <TBody>
            {products.data.map((p) => (
              <Tr key={p.id} className="relative">
                <Td>
                  <Link href={`/inventory/products/${p.id}`} className="font-medium after:absolute after:inset-0 hover:underline">
                    {p.name}
                  </Link>
                  <p className="font-mono text-xs text-hint">{p.sku}</p>
                </Td>
                <Td className="text-hint">{p.category?.name ?? "—"}</Td>
                <Td className="tabular text-right">{money(p.sellPrice)}</Td>
                <Td className="tabular text-right font-medium">
                  {p.trackStock ? (
                    <>
                      {p.onHand} <span className="text-xs font-normal text-hint">{p.unit}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </Td>
                {costs && <Td className="tabular text-right text-hint">{p.trackStock ? money(p.avgCost ?? 0) : "—"}</Td>}
                {costs && <Td className="tabular text-right">{p.trackStock ? money(p.stockValue ?? 0) : "—"}</Td>}
                <Td>{p.archived ? <StockBadge status="untracked" /> : <StockBadge status={p.stockStatus} />}</Td>
                <Td>
                  <ChevronRight className="size-4 text-hint-light" />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
