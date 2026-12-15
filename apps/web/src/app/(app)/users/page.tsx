import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { UsersView } from "./users-view";

export const metadata: Metadata = { title: "Users" };

export default function UsersPage() {
  return (
    <PermissionGate anyOf={["users.view"]}>
      <UsersView />
    </PermissionGate>
  );
}
