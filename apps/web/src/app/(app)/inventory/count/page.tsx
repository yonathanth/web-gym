import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { CountView } from "./count-view";

export const metadata: Metadata = { title: "Stock count" };

export default function CountPage() {
  return (
    <PermissionGate anyOf={["inventory.adjust"]}>
      <CountView />
    </PermissionGate>
  );
}
