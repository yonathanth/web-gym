import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { DaysView } from "./days-view";

export const metadata: Metadata = { title: "Finance" };

export default function FinancePage() {
  return (
    <PermissionGate anyOf={["finance.view"]}>
      <DaysView />
    </PermissionGate>
  );
}
