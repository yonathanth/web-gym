"use client";

import type { ReactNode } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { useCheckInEnabled } from "@/lib/app-settings";
import { SectionTabs } from "@/components/ui/section-tabs";
import { RangeProvider } from "./range";

const TABS = [
  { href: "/analytics", label: "Overview", exact: true },
  { href: "/analytics/daily", label: "Daily sales" },
  { href: "/analytics/vat", label: "VAT" },
  { href: "/analytics/products", label: "Products" },
  { href: "/analytics/memberships", label: "Memberships" },
];
const CHECK_IN_TAB = { href: "/analytics/check-ins", label: "Check-ins" };

export function AnalyticsShell({ businessName, children }: { businessName: string; children: ReactNode }) {
  const checkIn = useCheckInEnabled();
  return (
    <PermissionGate anyOf={["analytics.view"]}>
      <RangeProvider businessName={businessName}>
        <div className="print:hidden">
          <SectionTabs tabs={checkIn ? [...TABS, CHECK_IN_TAB] : TABS} />
        </div>
        {children}
      </RangeProvider>
    </PermissionGate>
  );
}
