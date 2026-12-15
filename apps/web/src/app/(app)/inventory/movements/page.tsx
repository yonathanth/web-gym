import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { MovementsView } from "./movements-view";

export const metadata: Metadata = { title: "Stock history" };

export default function MovementsPage() {
  return (
    <PermissionGate anyOf={["inventory.view"]}>
      <MovementsView />
    </PermissionGate>
  );
}
