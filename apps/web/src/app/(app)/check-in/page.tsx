import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { CheckInDesk } from "./check-in-desk";

export const metadata: Metadata = { title: "Check-in" };

export default function CheckInPage() {
  return (
    <PermissionGate anyOf={["checkin.operate"]}>
      <CheckInDesk />
    </PermissionGate>
  );
}
