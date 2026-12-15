import type { ReactNode } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { InventoryTabs } from "./inventory-tabs";

export default function InventoryLayout({ children }: { children: ReactNode }) {
  return (
    <PermissionGate anyOf={["inventory.view", "catalog.view"]}>
      <InventoryTabs />
      {children}
    </PermissionGate>
  );
}
