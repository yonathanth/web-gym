import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { ReceiptsView } from "./receipts-view";

export const metadata: Metadata = { title: "Stock receipts" };

export default function ReceiptsPage() {
  return (
    <PermissionGate anyOf={["inventory.view"]}>
      <ReceiptsView />
    </PermissionGate>
  );
}
