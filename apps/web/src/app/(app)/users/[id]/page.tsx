import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { UserDetailView } from "./user-detail-view";

export const metadata: Metadata = { title: "User" };

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PermissionGate anyOf={["users.view"]}>
      <UserDetailView id={id} />
    </PermissionGate>
  );
}
