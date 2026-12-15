import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { SalesView } from "./sales-view";

export const metadata: Metadata = { title: "Sales" };

export default function SalesPage() {
  return (
    <PermissionGate anyOf={["sales.view"]}>
      <SalesView />
    </PermissionGate>
  );
}
