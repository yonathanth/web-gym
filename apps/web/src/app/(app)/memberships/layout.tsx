import type { ReactNode } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { SectionTabs } from "@/components/ui/section-tabs";

export default function MembershipsLayout({ children }: { children: ReactNode }) {
  return (
    <PermissionGate anyOf={["members.view", "catalog.view"]}>
      <SectionTabs
        tabs={[
          { href: "/memberships", label: "Memberships", exact: true },
          { href: "/memberships/plans", label: "Plans" },
        ]}
      />
      {children}
    </PermissionGate>
  );
}
