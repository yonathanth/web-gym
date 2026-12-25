import { existsSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { DEFAULT_APPROVAL_THRESHOLD, DEFAULT_THEME_COLOR, passwordProblems, type Permission } from "@gym/shared";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { SETTING_KEYS } from "../src/settings/settings.keys.js";

if (!process.env.DATABASE_URL && existsSync("../../.env")) process.loadEnvFile("../../.env");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const settings: Record<string, unknown> = {
  [SETTING_KEYS.businessName]: "Elevate",
  [SETTING_KEYS.themeColor]: DEFAULT_THEME_COLOR,
  [SETTING_KEYS.approvalThreshold]: DEFAULT_APPROVAL_THRESHOLD,
};

const roles: { name: string; description: string; isOwner?: boolean; permissions: Permission[] }[] = [
  { name: "Owner", description: "Full access to everything. Can't be changed or deleted.", isOwner: true, permissions: [] },
  {
    name: "Manager",
    description: "Runs daily operations, approves voids and refunds, closes the day.",
    permissions: [
      "dashboard.view", "sales.view", "sales.view_all", "sales.create", "sales.discount", "sales.credit", "sales.debit", "sales.void", "sales.refund", "sales.approve",
      "cash.operate", "cash.view", "cash.manage", "members.view", "members.manage", "checkin.operate",
      "catalog.view", "catalog.manage", "inventory.view", "inventory.receive", "inventory.adjust",
      "finance.view", "expenses.manage", "finance.close", "fiscal.manage", "analytics.view", "reports.export",
      "users.view", "users.manage", "roles.view",
    ],
  },
  {
    name: "Front desk",
    description: "Sells at the counter, checks people in, registers members.",
    permissions: ["dashboard.view", "sales.view", "sales.create", "cash.operate", "members.view", "members.manage", "checkin.operate", "catalog.view"],
  },
  {
    name: "Accountant",
    description: "Reviews sales, cash and expenses, exports reports.",
    permissions: ["dashboard.view", "sales.view", "sales.view_all", "sales.credit", "cash.view", "finance.view", "expenses.manage", "fiscal.manage", "analytics.view", "reports.export", "inventory.view"],
  },
];

async function seedSettings() {
  for (const [key, value] of Object.entries(settings)) {
    await prisma.setting.upsert({ where: { key }, create: { key, value: value as object }, update: {} });
  }
}

async function seedRoles() {
  for (const role of roles) {
    const existing = await prisma.role.findUnique({ where: { name: role.name } });
    if (existing) continue;
    await prisma.role.create({
      data: {
        name: role.name,
        description: role.description,
        isOwner: role.isOwner ?? false,
        isSystem: true,
        permissions: { create: role.permissions.map((permission) => ({ permission })) },
      },
    });
    console.log(`Created role ${role.name}`);
  }
}

async function seedOwner() {
  const owners = await prisma.user.count({ where: { roles: { some: { role: { isOwner: true } } } } });
  if (owners > 0) return;

  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const fullName = process.env.SEED_OWNER_NAME?.trim();
  const password = process.env.SEED_OWNER_PASSWORD;
  if (!email || !fullName || !password) {
    console.warn("No owner exists. Set SEED_OWNER_EMAIL, SEED_OWNER_NAME and SEED_OWNER_PASSWORD, then run the seed again.");
    return;
  }
  const problems = passwordProblems(password, { email, fullName });
  if (problems.length) throw new Error(`SEED_OWNER_PASSWORD is too weak: ${problems.join(" ")}`);

  const ownerRole = await prisma.role.findFirstOrThrow({ where: { isOwner: true } });
  await prisma.user.create({
    data: { email, fullName, passwordHash: await hash(password), mustChangePassword: true, roles: { create: { roleId: ownerRole.id } } },
  });
  console.log(`Created owner ${email}. They must change the password and set up two-step sign-in at first sign-in.`);
}

async function main() {
  await seedSettings();
  await seedRoles();
  await seedOwner();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
