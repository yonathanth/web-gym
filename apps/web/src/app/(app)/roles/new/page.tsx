import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { RoleEditor } from "../role-editor";

export const metadata: Metadata = { title: "New role" };

export default function NewRolePage() {
  return (
    <PermissionGate anyOf={["roles.manage"]}>
      <RoleEditor />
    </PermissionGate>
  );
}
