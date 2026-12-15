import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { MembersView } from "./members-view";

export const metadata: Metadata = { title: "Members" };

export default function MembersPage() {
  return (
    <PermissionGate anyOf={["members.view"]}>
      <MembersView />
    </PermissionGate>
  );
}
