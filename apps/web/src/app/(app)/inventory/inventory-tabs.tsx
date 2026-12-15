"use client";

import { SectionTabs, type SectionTab } from "@/components/ui/section-tabs";
import { useCan } from "@/lib/session";

export function InventoryTabs() {
  const can = useCan();
  const tabs: SectionTab[] = [
    { href: "/inventory", label: "Products", exact: true },
    ...(can("inventory.view") ? [{ href: "/inventory/movements", label: "Stock history" }, { href: "/inventory/receipts", label: "Receipts" }] : []),
    ...(can("inventory.adjust") ? [{ href: "/inventory/count", label: "Stock count" }] : []),
    ...(can(["inventory.view", "inventory.receive", "catalog.view"], "any") ? [{ href: "/inventory/suppliers", label: "Suppliers" }] : []),
    { href: "/inventory/categories", label: "Categories" },
  ];
  return <SectionTabs tabs={tabs} />;
}
