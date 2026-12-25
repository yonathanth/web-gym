export type PermissionDefinition = {
  key: string;
  label: string;
  description: string;
  sensitive?: boolean;
};

export type PermissionGroup = {
  key: string;
  label: string;
  permissions: readonly PermissionDefinition[];
};

export const PERMISSION_GROUPS = [
  {
    key: "dashboard",
    label: "Dashboard",
    permissions: [{ key: "dashboard.view", label: "View dashboard", description: "See today's summary and key numbers." }],
  },
  {
    key: "sales",
    label: "Sales",
    permissions: [
      { key: "sales.view", label: "View own sales", description: "See their own sales from today and reprint those receipts." },
      { key: "sales.view_all", label: "View all sales", description: "See every sale from any day and any cashier, with payment details." },
      { key: "sales.create", label: "Make sales", description: "Use the point of sale to sell items, memberships and passes." },
      { key: "sales.discount", label: "Give discounts", description: "Apply discounts to sale lines or whole sales." },
      { key: "sales.credit", label: "Sell on credit", description: "Let a known customer pay later, and record those payments.", sensitive: true },
      { key: "sales.debit", label: "Charge more on a sale", description: "Add a debit note to a past sale that was undercharged.", sensitive: true },
      { key: "sales.void", label: "Void sales", description: "Cancel a sale with a reason. Creates a reversing entry.", sensitive: true },
      { key: "sales.refund", label: "Refund sales", description: "Return money for a sale with a reason.", sensitive: true },
      { key: "sales.approve", label: "Approve voids and refunds", description: "Give second approval for voids and refunds above the limit.", sensitive: true },
    ],
  },
  {
    key: "cash",
    label: "Cash drawer",
    permissions: [
      { key: "cash.operate", label: "Open and close own drawer", description: "Start a shift with a float and close it with a count." },
      { key: "cash.view", label: "View all drawers", description: "See every cash session and its variance." },
      { key: "cash.manage", label: "Manage drawers", description: "Force-close drawers and record cash movements.", sensitive: true },
    ],
  },
  {
    key: "members",
    label: "Members",
    permissions: [
      { key: "members.view", label: "View members", description: "Search members and see their memberships and visits." },
      { key: "members.manage", label: "Manage members", description: "Add and edit members, freeze and cancel memberships." },
      { key: "members.export", label: "Export member data", description: "Download member personal data.", sensitive: true },
      { key: "checkin.operate", label: "Check people in", description: "Validate memberships and day passes at the door." },
    ],
  },
  {
    key: "catalog",
    label: "Catalog",
    permissions: [
      { key: "catalog.view", label: "View catalog", description: "See products, membership plans and day passes." },
      { key: "catalog.manage", label: "Manage catalog", description: "Create and edit products, plans, passes and prices." },
    ],
  },
  {
    key: "inventory",
    label: "Inventory",
    permissions: [
      { key: "inventory.view", label: "View stock", description: "See stock levels and movement history." },
      { key: "inventory.receive", label: "Receive stock", description: "Record goods received from suppliers." },
      { key: "inventory.adjust", label: "Adjust stock", description: "Correct counts and write off damaged items.", sensitive: true },
    ],
  },
  {
    key: "finance",
    label: "Finance",
    permissions: [
      { key: "finance.view", label: "View finance", description: "See revenue, payments, expenses and the ledger." },
      { key: "expenses.manage", label: "Record expenses", description: "Add and categorize expenses." },
      { key: "finance.close", label: "Close business day", description: "Lock a day so nothing more can be posted.", sensitive: true },
      { key: "fiscal.manage", label: "Manage fiscal receipts", description: "Retry and review fiscal receipt submissions." },
    ],
  },
  {
    key: "analytics",
    label: "Analytics and reports",
    permissions: [
      { key: "analytics.view", label: "View analytics", description: "See charts and trends." },
      { key: "reports.export", label: "Export reports", description: "Download reports as Excel or PDF." },
    ],
  },
  {
    key: "admin",
    label: "Administration",
    permissions: [
      { key: "users.view", label: "View users", description: "See staff accounts and their roles." },
      { key: "users.manage", label: "Manage users", description: "Create users, assign roles, reset passwords and sign-in.", sensitive: true },
      { key: "roles.view", label: "View roles", description: "See roles and their permissions." },
      { key: "roles.manage", label: "Manage roles", description: "Create roles and change what they can do.", sensitive: true },
      { key: "settings.manage", label: "Manage settings", description: "Change business details, theme, tax and security policy.", sensitive: true },
      { key: "audit.view", label: "View audit log", description: "See who did what and verify the log's integrity.", sensitive: true },
    ],
  },
] as const satisfies readonly PermissionGroup[];

export type Permission = (typeof PERMISSION_GROUPS)[number]["permissions"][number]["key"];

export const ALL_PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

const PERMISSION_SET: ReadonlySet<string> = new Set(ALL_PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

export const SENSITIVE_PERMISSIONS: ReadonlySet<Permission> = new Set(
  PERMISSION_GROUPS.flatMap((g) => g.permissions.filter((p): p is typeof p & { sensitive: true } => "sensitive" in p && p.sensitive).map((p) => p.key)),
);

export const MFA_REQUIRED_PERMISSIONS: readonly Permission[] = ["users.manage", "roles.manage", "settings.manage", "audit.view"];

export function requiresMfa(permissions: readonly string[]): boolean {
  return MFA_REQUIRED_PERMISSIONS.some((p) => permissions.includes(p));
}
