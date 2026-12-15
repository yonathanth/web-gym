import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { ReceiptDetailView } from "./receipt-detail";

export const metadata: Metadata = { title: "Stock receipt" };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PermissionGate anyOf={["inventory.view"]}>
      <ReceiptDetailView id={id} />
    </PermissionGate>
  );
}
