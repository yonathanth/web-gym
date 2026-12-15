"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReceiptDetail } from "@gym/shared";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Card, CardHeader, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";

export function ReceiptDetailView({ id }: { id: string }) {
  const receipt = useQuery({ queryKey: ["inventory", "receipts", id], queryFn: () => api<ReceiptDetail>(`/inventory/receipts/${id}`) });
  if (receipt.isLoading) return <Skeleton className="h-80 rounded-2xl" />;
  if (!receipt.data) return <EmptyState title="Receipt not found" body={(receipt.error as ApiError | null)?.message} />;
  const r = receipt.data;

  return (
    <>
      <Link href="/inventory/receipts" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Receipts
      </Link>
      <PageHeader title={<span className="font-mono">{r.number}</span>} subtitle={`Received ${formatDateTime(r.receivedAt)}${r.receivedBy ? ` by ${r.receivedBy.fullName}` : ""}`} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Table>
          <THead>
            <tr>
              <Th>Product</Th>
              <Th className="text-right">Quantity</Th>
              <Th className="text-right">Unit cost</Th>
              <Th className="text-right">Total</Th>
            </tr>
          </THead>
          <TBody>
            {r.lines.map((l) => (
              <Tr key={l.productId}>
                <Td>
                  <Link href={`/inventory/products/${l.productId}`} className="font-medium hover:underline">
                    {l.name}
                  </Link>
                  <p className="font-mono text-xs text-hint">{l.sku}</p>
                </Td>
                <Td className="tabular text-right">
                  {l.quantity} <span className="text-xs text-hint">{l.unit}</span>
                </Td>
                <Td className="tabular text-right">{money(l.unitCost)}</Td>
                <Td className="tabular text-right font-medium">{money(l.totalCost)}</Td>
              </Tr>
            ))}
            <tr className="border-t border-separator">
              <Td colSpan={3} className="text-right font-semibold">
                Total
              </Td>
              <Td className="tabular text-right text-base font-bold">{money(r.totalCost)}</Td>
            </tr>
          </TBody>
        </Table>
        <Card>
          <CardHeader title="Delivery" />
          <dl className="flex flex-col gap-3 text-sm">
            <div>
              <dt className="text-hint">Supplier</dt>
              <dd className="font-medium">{r.supplier?.name ?? "None"}</dd>
            </div>
            <div>
              <dt className="text-hint">Invoice / delivery note</dt>
              <dd className="font-medium">{r.reference ?? "None"}</dd>
            </div>
            {r.note && (
              <div>
                <dt className="text-hint">Note</dt>
                <dd>{r.note}</dd>
              </div>
            )}
          </dl>
        </Card>
      </div>
    </>
  );
}
