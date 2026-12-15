import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { RoleDetail } from "./role-detail";

export const metadata: Metadata = { title: "Role" };

export default async function RolePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PermissionGate anyOf={["roles.view"]}>
      <RoleDetail id={id} />
    </PermissionGate>
  );
}
