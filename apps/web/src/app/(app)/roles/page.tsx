import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { RolesView } from "./roles-view";

export const metadata: Metadata = { title: "Roles" };

export default function RolesPage() {
  return (
    <PermissionGate anyOf={["roles.view"]}>
      <RolesView />
    </PermissionGate>
  );
}
