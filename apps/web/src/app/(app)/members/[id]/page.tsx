import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { MemberDetailView } from "./member-detail";

export const metadata: Metadata = { title: "Member" };

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PermissionGate anyOf={["members.view"]}>
      <MemberDetailView id={id} />
    </PermissionGate>
  );
}
