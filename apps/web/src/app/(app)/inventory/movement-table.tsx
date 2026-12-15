"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import type { MovementPage } from "@gym/shared";
import { History } from "lucide-react";
import Link from "next/link";
import { Button, EmptyState, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { movementLabel, Quantity } from "./inventory-ui";

export function MovementTable({ filters, showProduct = true }: { filters: Record<string, string>; showProduct?: boolean }) {
  const log = useInfiniteQuery({
    queryKey: ["inventory", "movements", filters],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: "50" });
      for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
      if (pageParam) q.set("cursor", pageParam);
      return api<MovementPage>(`/inventory/movements?${q.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const entries = log.data?.pages.flatMap((p) => p.entries) ?? [];
  if (log.isLoading) return <Skeleton className="h-64 rounded-2xl" />;
  if (log.error) return <Alert tone="danger">{(log.error as ApiError).message}</Alert>;
  if (!entries.length) return <EmptyState icon={<History />} title="No stock movements yet" />;

  return (
    <>
      <Table>
        <THead>
          <tr>
            <Th>When</Th>
            {showProduct && <Th>Product</Th>}
            <Th>What</Th>
            <Th className="text-right">Change</Th>
            <Th className="text-right">Cost</Th>
            <Th className="text-right">Stock after</Th>
            <Th>By</Th>
          </tr>
        </THead>
        <TBody>
          {entries.map((m) => (
            <Tr key={m.id}>
              <Td className="tabular whitespace-nowrap text-hint">{formatDateTime(m.at)}</Td>
              {showProduct && (
                <Td>
                  <Link href={`/inventory/products/${m.product.id}`} className="font-medium hover:underline">
                    {m.product.name}
                  </Link>
                </Td>
              )}
              <Td>
                <span className="font-medium">{movementLabel(m)}</span>
                {m.receipt && (
                  <Link href={`/inventory/receipts/${m.receipt.id}`} className="ml-2 font-mono text-xs text-brand-ink hover:underline">
                    {m.receipt.number}
                  </Link>
                )}
                {m.note && <p className="max-w-xs truncate text-[13px] text-hint" title={m.note}>{m.note}</p>}
              </Td>
              <Td className="text-right">
                <Quantity value={m.quantity} unit={m.product.unit} />
              </Td>
              <Td className="tabular text-right text-hint">{money(Math.abs(m.totalCost))}</Td>
              <Td className="tabular text-right">{m.onHandAfter}</Td>
              <Td className="text-hint">{m.actor?.fullName ?? "System"}</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      {log.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={() => log.fetchNextPage()} loading={log.isFetchingNextPage}>
            Load older
          </Button>
        </div>
      )}
    </>
  );
}
