import type { Metadata } from "next";
import { Suspense } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { AuditView } from "./audit-view";

export const metadata: Metadata = { title: "Audit log" };

export default function AuditPage() {
  return (
    <PermissionGate anyOf={["audit.view"]}>
      <Suspense>
        <AuditView />
      </Suspense>
    </PermissionGate>
  );
}
