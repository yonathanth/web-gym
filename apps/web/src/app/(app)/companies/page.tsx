import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { CompaniesView } from "./companies-view";

export const metadata: Metadata = { title: "Companies" };

export default function Page() {
  return (
    <PermissionGate anyOf={["members.view"]}>
      <CompaniesView />
    </PermissionGate>
  );
}
