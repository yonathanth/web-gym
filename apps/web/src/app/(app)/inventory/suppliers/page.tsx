import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { SuppliersView } from "./suppliers-view";

export const metadata: Metadata = { title: "Suppliers" };

export default function SuppliersPage() {
  return (
    <PermissionGate anyOf={["inventory.view", "inventory.receive", "catalog.view"]}>
      <SuppliersView />
    </PermissionGate>
  );
}
