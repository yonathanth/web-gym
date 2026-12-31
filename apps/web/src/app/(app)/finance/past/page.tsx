import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { PastInvoicesView } from "./past-view";

export const metadata: Metadata = { title: "Paper invoices" };

export default function PastInvoicesPage() {
  return (
    <PermissionGate anyOf={["sales.view_all"]}>
      <PastInvoicesView />
    </PermissionGate>
  );
}
