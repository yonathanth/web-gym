import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { DrawersView } from "./drawers-view";

export const metadata: Metadata = { title: "Cash drawers" };

export default function DrawersPage() {
  return (
    <PermissionGate anyOf={["cash.view", "cash.manage"]}>
      <DrawersView />
    </PermissionGate>
  );
}
