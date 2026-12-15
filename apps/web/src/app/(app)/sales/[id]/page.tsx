import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { SaleDetailView } from "./sale-detail";

export const metadata: Metadata = { title: "Sale" };

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PermissionGate anyOf={["sales.view"]}>
      <SaleDetailView id={id} />
    </PermissionGate>
  );
}
