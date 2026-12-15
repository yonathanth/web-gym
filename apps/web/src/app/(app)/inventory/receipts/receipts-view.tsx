"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReceiptSummary } from "@gym/shared";
import { ChevronRight, Truck } from "lucide-react";
import Link from "next/link";
import { ButtonLink, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { useCan } from "@/lib/session";

export function ReceiptsView() {
  const can = useCan();
  const receipts = useQuery({ queryKey: ["inventory", "receipts"], queryFn: () => api<ReceiptSummary[]>("/inventory/receipts") });

  return (
    <>
      <PageHeader
        title="Stock receipts"
        subtitle="Every delivery recorded, newest first."
        actions={
          can("inventory.receive") && (
            <ButtonLink href="/inventory/receive" variant="brand">
              <Truck /> Receive stock
            </ButtonLink>
          )
        }
      />
      {receipts.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : receipts.error ? (
        <Alert tone="danger">{(receipts.error as ApiError).message}</Alert>
      ) : !receipts.data?.length ? (
        <EmptyState icon={<Truck />} title="No deliveries recorded yet" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Receipt</Th>
              <Th>Received</Th>
              <Th>Supplier</Th>
              <Th>Reference</Th>
              <Th className="text-right">Items</Th>
              <Th className="text-right">Total cost</Th>
              <Th>By</Th>
              <Th className="w-8" />
            </tr>
          </THead>
          <TBody>
            {receipts.data.map((r) => (
              <Tr key={r.id} className="relative">
                <Td>
                  <Link href={`/inventory/receipts/${r.id}`} className="font-mono font-medium after:absolute after:inset-0 hover:underline">
                    {r.number}
                  </Link>
                </Td>
                <Td className="tabular whitespace-nowrap text-hint">{formatDateTime(r.receivedAt)}</Td>
                <Td>{r.supplier?.name ?? <span className="text-hint">—</span>}</Td>
                <Td className="text-hint">{r.reference ?? "—"}</Td>
                <Td className="tabular text-right">{r.lineCount}</Td>
                <Td className="tabular text-right font-medium">{money(r.totalCost)}</Td>
                <Td className="text-hint">{r.receivedBy?.fullName ?? "—"}</Td>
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
