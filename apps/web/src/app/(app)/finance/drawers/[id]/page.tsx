import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { DrawerDetailView } from "./drawer-detail";

export const metadata: Metadata = { title: "Cash drawer" };

export default async function DrawerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PermissionGate anyOf={["cash.view", "cash.manage"]}>
      <DrawerDetailView id={id} />
    </PermissionGate>
  );
}
