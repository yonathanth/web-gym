import type { Permission } from "@gym/shared";
import {
  BadgePercent,
  BarChart3,
  Boxes,
  Building2,
  CreditCard,
  KeyRound,
  Receipt,
  LayoutDashboard,
  Palette,
  ScanLine,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Ticket,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; ready: boolean; anyOf?: Permission[]; devOnly?: boolean; checkIn?: boolean };
export type NavGroup = { label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  { label: "Overview", items: [{ href: "/", label: "Dashboard", icon: LayoutDashboard, ready: true }] },
  {
    label: "Front desk",
    items: [
      { href: "/pos", label: "Point of sale", icon: ShoppingCart, ready: true, anyOf: ["sales.create"] },
      { href: "/sales", label: "Sales", icon: Receipt, ready: true, anyOf: ["sales.view"] },
      { href: "/check-in", label: "Check-in", icon: ScanLine, ready: true, anyOf: ["checkin.operate"], checkIn: true },
    ],
  },
  {
    label: "Manage",
    items: [
      { href: "/members", label: "Members", icon: Users, ready: true, anyOf: ["members.view"] },
      { href: "/companies", label: "Companies", icon: Building2, ready: true, anyOf: ["members.view"] },
      { href: "/memberships", label: "Memberships", icon: CreditCard, ready: true, anyOf: ["members.view", "catalog.view"] },
      { href: "/passes", label: "Day passes", icon: Ticket, ready: true, anyOf: ["catalog.view", "checkin.operate"] },
      { href: "/promotions", label: "Promotions", icon: BadgePercent, ready: true, anyOf: ["catalog.view"] },
      { href: "/inventory", label: "Inventory", icon: Boxes, ready: true, anyOf: ["inventory.view", "catalog.view"] },
    ],
  },
  {
    label: "Money",
    items: [
      { href: "/finance", label: "Finance", icon: Wallet, ready: true, anyOf: ["finance.view", "cash.view", "cash.manage", "expenses.manage", "sales.credit", "fiscal.manage"] },
      { href: "/analytics", label: "Analytics", icon: BarChart3, ready: true, anyOf: ["analytics.view"] },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/users", label: "Users", icon: Users, ready: true, anyOf: ["users.view"] },
      { href: "/roles", label: "Roles", icon: ShieldCheck, ready: true, anyOf: ["roles.view"] },
      { href: "/audit", label: "Audit log", icon: ScrollText, ready: true, anyOf: ["audit.view"] },
      { href: "/settings", label: "Settings", icon: Settings, ready: true, anyOf: ["settings.manage"] },
      { href: "/ui", label: "UI kit", icon: Palette, ready: true, devOnly: true, anyOf: ["roles.view"] },
    ],
  },
  { label: "You", items: [{ href: "/account", label: "Account & security", icon: KeyRound, ready: true }] },
];

export function visibleNav(permissions: readonly string[], checkInEnabled: boolean): NavGroup[] {
  const isDev = process.env.NODE_ENV !== "production";
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => (!item.devOnly || isDev) && (!item.checkIn || checkInEnabled) && (!item.anyOf || item.anyOf.some((p) => permissions.includes(p)))),
  })).filter((group) => group.items.length > 0);
}

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
