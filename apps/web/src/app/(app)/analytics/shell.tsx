"use client";

import type { ReactNode } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { SectionTabs } from "@/components/ui/section-tabs";
import { RangeProvider } from "./range";

const TABS = [
  { href: "/analytics", label: "Overview", exact: true },
  { href: "/analytics/daily", label: "Daily sales" },
  { href: "/analytics/vat", label: "VAT" },
  { href: "/analytics/products", label: "Products" },
  { href: "/analytics/memberships", label: "Memberships" },
  { href: "/analytics/check-ins", label: "Check-ins" },
];

export function AnalyticsShell({ businessName, children }: { businessName: string; children: ReactNode }) {
  return (
    <PermissionGate anyOf={["analytics.view"]}>
      <RangeProvider businessName={businessName}>
        <div className="print:hidden">
          <SectionTabs tabs={TABS} />
        </div>
        {children}
      </RangeProvider>
    </PermissionGate>
  );
}
