import type { Metadata } from "next";
import { Suspense } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { ReceiveForm } from "./receive-form";

export const metadata: Metadata = { title: "Receive stock" };

export default function ReceivePage() {
  return (
    <PermissionGate anyOf={["inventory.receive"]}>
      <Suspense>
        <ReceiveForm />
      </Suspense>
    </PermissionGate>
  );
}
