import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { CreditView } from "./credit-view";

export const metadata: Metadata = { title: "Owed to us" };

export default function Page() {
  return (
    <PermissionGate anyOf={["sales.credit"]}>
      <CreditView />
    </PermissionGate>
  );
}
