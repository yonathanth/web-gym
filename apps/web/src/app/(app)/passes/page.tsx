import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { PassesView } from "./passes-view";

export const metadata: Metadata = { title: "Day passes" };

export default function PassesPage() {
  return (
    <PermissionGate anyOf={["catalog.view", "checkin.operate"]}>
      <PassesView />
    </PermissionGate>
  );
}
