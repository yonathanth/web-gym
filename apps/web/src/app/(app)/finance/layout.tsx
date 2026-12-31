"use client";

import type { ReactNode } from "react";
import { PermissionGate } from "@/components/auth/permission-gate";
import { SectionTabs, type SectionTab } from "@/components/ui/section-tabs";
import { useCan } from "@/lib/session";

export default function FinanceLayout({ children }: { children: ReactNode }) {
  const can = useCan();
  const tabs: SectionTab[] = [
    ...(can("finance.view") ? [{ href: "/finance", label: "Days", exact: true }] : []),
    ...(can(["cash.view", "cash.manage"], "any") ? [{ href: "/finance/drawers", label: "Cash drawers" }] : []),
    ...(can(["finance.view", "expenses.manage"], "any") ? [{ href: "/finance/expenses", label: "Expenses" }] : []),
    ...(can("sales.credit") ? [{ href: "/finance/credit", label: "Owed to us" }] : []),
    ...(can("fiscal.manage") ? [{ href: "/finance/fiscal", label: "Invoices" }] : []),
    ...(can("sales.view_all") ? [{ href: "/finance/past", label: "Paper invoices" }] : []),
  ];
  return (
    <PermissionGate anyOf={["finance.view", "cash.view", "cash.manage", "expenses.manage", "sales.credit", "fiscal.manage"]}>
      <SectionTabs tabs={tabs} />
      {children}
    </PermissionGate>
  );
}
