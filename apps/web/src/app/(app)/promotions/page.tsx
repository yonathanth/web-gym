import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { PromotionsView } from "./promotions-view";

export const metadata: Metadata = { title: "Promotions" };

export default function Page() {
  return (
    <PermissionGate anyOf={["catalog.view"]}>
      <PromotionsView />
    </PermissionGate>
  );
}
