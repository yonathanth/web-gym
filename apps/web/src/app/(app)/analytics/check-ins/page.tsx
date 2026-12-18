import type { Metadata } from "next";
import { CheckInGate } from "@/components/auth/check-in-gate";
import { CheckInsView } from "./view";

export const metadata: Metadata = { title: "Check-in report" };

export default function Page() {
  return (
    <CheckInGate>
      <CheckInsView />
    </CheckInGate>
  );
}
