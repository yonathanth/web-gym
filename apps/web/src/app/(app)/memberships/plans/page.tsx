import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { PlansView } from "./plans-view";

export const metadata: Metadata = { title: "Membership plans" };

export default function PlansPage() {
  return (
    <PermissionGate anyOf={["catalog.view", "members.view"]}>
      <PlansView />
    </PermissionGate>
  );
}
