import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { FiscalView } from "./fiscal-view";

export const metadata: Metadata = { title: "Fiscal receipts" };

export default function FiscalPage() {
  return (
    <PermissionGate anyOf={["fiscal.manage"]}>
      <FiscalView />
    </PermissionGate>
  );
}
