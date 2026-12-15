import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { PosView } from "./pos-view";

export const metadata: Metadata = { title: "Point of sale" };

export default function PosPage() {
  return (
    <PermissionGate anyOf={["sales.create"]}>
      <PosView />
    </PermissionGate>
  );
}
