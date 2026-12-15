import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { DayDetailView } from "./day-detail";

export const metadata: Metadata = { title: "Business day" };

export default async function DayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  return (
    <PermissionGate anyOf={["finance.view"]}>
      <DayDetailView date={date} />
    </PermissionGate>
  );
}
