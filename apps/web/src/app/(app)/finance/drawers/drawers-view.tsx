"use client";

import { useQuery } from "@tanstack/react-query";
import type { DrawerSummary } from "@gym/shared";
import { Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Chip, EmptyState, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";

export function DrawersView() {
  const [status, setStatus] = useState<"open" | "closed" | "">("");
  const drawers = useQuery({ queryKey: ["drawers", "list", status], queryFn: () => api<DrawerSummary[]>(`/drawers${status ? `?status=${status}` : ""}`) });

  return (
    <>
      <PageHeader title="Cash drawers" subtitle="Each shift's float, cash taken, and what was counted at the end." />
      <div className="mb-4 flex gap-2">
        <Chip selected={status === ""} onClick={() => setStatus("")}>
          All
        </Chip>
        <Chip selected={status === "open"} onClick={() => setStatus("open")}>
          Open
        </Chip>
        <Chip selected={status === "closed"} onClick={() => setStatus("closed")}>
          Closed
        </Chip>
      </div>
      {drawers.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : !drawers.data?.length ? (
        <EmptyState icon={<Wallet />} title="No drawers" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Drawer</Th>
              <Th>Staff</Th>
              <Th>Opened</Th>
              <Th>Closed</Th>
              <Th className="text-right">Float</Th>
              <Th className="text-right">Expected</Th>
              <Th className="text-right">Counted</Th>
              <Th className="text-right">Over / short</Th>
            </tr>
          </THead>
          <TBody>
            {drawers.data.map((d) => (
              <Tr key={d.id}>
                <Td>
                  <Link href={`/finance/drawers/${d.id}`} className="font-mono font-medium hover:underline">
                    {d.number}
                  </Link>
                </Td>
                <Td>{d.user.fullName}</Td>
                <Td className="text-hint">{formatDateTime(d.openedAt)}</Td>
                <Td className="text-hint">{d.closedAt ? formatDateTime(d.closedAt) : <Badge tone="brand" dot>Open</Badge>}</Td>
                <Td className="tabular text-right">{money(d.openingFloat)}</Td>
                <Td className="tabular text-right">{d.expected === null ? "—" : money(d.expected)}</Td>
                <Td className="tabular text-right">{d.counted === null ? "—" : money(d.counted)}</Td>
                <Td className={d.variance ? "tabular text-right font-semibold text-danger" : "tabular text-right"}>
                  {d.variance === null ? "—" : money(d.variance)}
                  {d.forceClosed && <p className="text-xs font-normal text-hint">force closed</p>}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
