"use client";

import type { ReactNode } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { PageHeader } from "@/components/ui";
import { SectionTabs } from "@/components/ui/section-tabs";

const TABS = [
  { href: "/settings", label: "Business and receipt", exact: true },
  { href: "/settings/theme", label: "Theme" },
  { href: "/settings/money", label: "VAT and approvals" },
  { href: "/settings/security", label: "Security policy" },
  { href: "/settings/features", label: "Features" },
];

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <PermissionGate anyOf={["settings.manage"]}>
      <PageHeader title="Settings" subtitle="Every change here is recorded in the audit log." />
      <SectionTabs tabs={TABS} />
      {children}
    </PermissionGate>
  );
}
