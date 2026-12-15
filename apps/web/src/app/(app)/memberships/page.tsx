import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { MembershipsView } from "./memberships-view";

export const metadata: Metadata = { title: "Memberships" };

export default function MembershipsPage() {
  return (
    <PermissionGate anyOf={["members.view"]}>
      <MembershipsView />
    </PermissionGate>
  );
}
