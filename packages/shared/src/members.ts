import { z } from "zod";
import { MAX_PRICE_SANTIM } from "./inventory.js";
import type { DurationUnit } from "./dates.js";

export const AREAS = { gym: "Gym", spa: "Spa" } as const;
export type Area = keyof typeof AREAS;
export const areaSchema = z.enum(["gym", "spa"]);

const santim = z.number().int().min(0).max(MAX_PRICE_SANTIM);
const isoDate = z.iso.date("Use a valid date");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();
const phone = z
  .string()
  .trim()
  .regex(/^(\+?[0-9 ]{9,16})?$/, "Enter a valid phone number")
  .transform((v) => v.replace(/\s/g, "") || null)
  .nullable()
  .optional();

export const planSchema = z
  .object({
    name: z.string().trim().min(2, "Enter a plan name").max(80),
    description: z.string().trim().max(300).optional().default(""),
    kind: z.enum(["single", "group"]),
    maxMembers: z.number().int().min(1).max(50).default(1),
    durationValue: z.number().int().min(1, "Duration must be at least 1").max(365),
    durationUnit: z.enum(["day", "week", "month", "year"]),
    price: santim,
    taxRateBp: z.number().int().min(0).max(5000).optional(),
    priceIncludesTax: z.boolean().default(true),
    access: z.array(areaSchema).min(1, "Pick at least one area").transform((a) => [...new Set(a)].sort()),
    maxFreezeDays: z.number().int().min(0).max(365).default(0),
  })
  .transform((p) => ({ ...p, maxMembers: p.kind === "single" ? 1 : p.maxMembers }))
  .refine((p) => p.kind === "single" || p.maxMembers >= 2, { message: "A group plan needs at least 2 people", path: ["maxMembers"] });
export type PlanInput = z.input<typeof planSchema>;

export const passProductSchema = z.object({
  name: z.string().trim().min(2, "Enter a pass name").max(80),
  description: z.string().trim().max(300).optional().default(""),
  area: areaSchema,
  price: santim,
  taxRateBp: z.number().int().min(0).max(5000).optional(),
  priceIncludesTax: z.boolean().default(true),
  validityDays: z.number().int().min(1).max(90).default(1),
  entries: z.number().int().min(1).max(100).default(1),
});
export type PassProductInput = z.input<typeof passProductSchema>;

export const memberSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the member's full name").max(100),
  phone,
  gender: z.enum(["female", "male"]).nullable().optional(),
  dateOfBirth: isoDate.nullable().optional(),
  emergencyName: optionalText(100),
  emergencyPhone: phone,
  notes: optionalText(500),
});
export type MemberInput = z.input<typeof memberSchema>;

export const memberListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["active", "inactive", "archived"]).optional(),
  membership: z.enum(["active", "frozen", "scheduled", "pending_payment", "expired", "none"]).optional(),
});

export const createMembershipSchema = z.object({
  planId: z.uuid(),
  ownerId: z.uuid(),
  memberIds: z.array(z.uuid()).max(49).default([]),
  startDate: isoDate,
});
export type CreateMembershipInput = z.input<typeof createMembershipSchema>;

export const freezeSchema = z.object({
  startDate: isoDate,
  days: z.number().int().min(1).max(365),
  reason: z.string().trim().min(3, "Give a reason").max(300),
});
export type FreezeInput = z.input<typeof freezeSchema>;

export const cancelSchema = z.object({ reason: z.string().trim().min(3, "Give a reason").max(300) });

export const membershipListQuerySchema = z.object({
  status: z.enum(["pending_payment", "active", "scheduled", "frozen", "expired", "cancelled"]).optional(),
  expiringWithinDays: z.coerce.number().int().min(0).max(90).optional(),
  planId: z.uuid().optional(),
});

export const checkInSchema = z
  .object({
    area: areaSchema,
    memberId: z.uuid().optional(),
    scan: z.string().trim().min(4).max(200).optional(),
    note: optionalText(200),
  })
  .refine((c) => !!c.memberId !== !!c.scan, "Pick a member or scan a card or pass");
export type CheckInInput = z.input<typeof checkInSchema>;

export const checkInListQuerySchema = z.object({
  date: isoDate.optional(),
  area: areaSchema.optional(),
  result: z.enum(["allowed", "denied"]).optional(),
  memberId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const MEMBER_CARD_PREFIX = "GYMM1:";
export const PASS_CODE_PATTERN = /^[A-Z2-9]{4}-?[A-Z2-9]{4}$/;

export type MembershipStatus = "pending_payment" | "scheduled" | "active" | "frozen" | "expired" | "cancelled";

export const MEMBERSHIP_STATUS_LABELS: Record<MembershipStatus, string> = {
  pending_payment: "Awaiting payment",
  scheduled: "Starts later",
  active: "Active",
  frozen: "Frozen",
  expired: "Expired",
  cancelled: "Cancelled",
};

export type PlanSummary = {
  id: string;
  name: string;
  description: string;
  kind: "single" | "group";
  maxMembers: number;
  durationValue: number;
  durationUnit: DurationUnit;
  price: number;
  taxRateBp: number;
  priceIncludesTax: boolean;
  access: Area[];
  maxFreezeDays: number;
  archived: boolean;
  activeCount: number;
};

export type PassProductSummary = {
  id: string;
  name: string;
  description: string;
  area: Area;
  price: number;
  taxRateBp: number;
  priceIncludesTax: boolean;
  validityDays: number;
  entries: number;
  archived: boolean;
  issuedCount: number;
};

/** Where a member stands: their best membership, or none at all. */
export type MemberStanding = Exclude<MembershipStatus, "cancelled"> | "none";
export const MEMBER_STANDINGS: Record<MemberStanding, string> = {
  active: "Active",
  frozen: "Frozen",
  scheduled: "Starts later",
  pending_payment: "Awaiting payment",
  expired: "Expired",
  none: "No membership",
};
export type MemberStats = { total: number; archived: number } & Record<MemberStanding, number>;

export type MemberSummary = {
  id: string;
  memberNumber: string;
  fullName: string;
  phone: string | null;
  status: "active" | "inactive" | "archived";
  membership: MemberStanding;
  currentPlan: string | null;
  validUntil: string | null;
  lastCheckInAt: string | null;
  createdAt: string;
};

export type MemberDetail = MemberSummary & {
  gender: "female" | "male" | null;
  dateOfBirth: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
  notes: string | null;
  memberships: MembershipSummary[];
  pastInvoices: { id: string; number: string | null; date: string; service: string; amount: number | null }[];
};

export type FreezeEntry = { id: string; startDate: string; endDate: string; days: number; reason: string; ended: boolean };

export type MembershipSummary = {
  id: string;
  number: string;
  planId: string;
  planName: string;
  kind: "single" | "group";
  maxMembers: number;
  access: Area[];
  price: number;
  status: MembershipStatus;
  startDate: string;
  endDate: string;
  daysLeft: number | null;
  owner: { id: string; fullName: string; memberNumber: string };
  members: { id: string; fullName: string; memberNumber: string }[];
  freezes: FreezeEntry[];
  freezeDaysUsed: number;
  maxFreezeDays: number;
  cancelReason: string | null;
  createdAt: string;
};

export type DayPassSummary = {
  id: string;
  code: string;
  productName: string;
  area: Area;
  holderName: string | null;
  validFrom: string;
  validUntil: string;
  entriesAllowed: number;
  entriesUsed: number;
  status: "valid" | "used" | "expired" | "void" | "not_started";
  createdAt: string;
};

export type CheckInResult = {
  id: string;
  allowed: boolean;
  area: Area;
  message: string;
  warning: string | null;
  member: { id: string; fullName: string; memberNumber: string } | null;
  membership: { id: string; number: string; planName: string; endDate: string; daysLeft: number } | null;
  pass: { id: string; code: string; productName: string; entriesLeft: number } | null;
  at: string;
};

export type CheckInEntry = {
  id: string;
  at: string;
  area: Area;
  allowed: boolean;
  reason: string | null;
  method: "search" | "card" | "pass";
  member: { id: string; fullName: string; memberNumber: string } | null;
  pass: { id: string; code: string } | null;
  actor: { id: string; fullName: string } | null;
};

export type CheckInStats = { date: string; total: number; gym: number; spa: number; denied: number; uniqueMembers: number; byHour: { hour: number; count: number }[] };

export function formatMemberNumber(n: number): string {
  return `M-${String(n).padStart(6, "0")}`;
}

export function formatMembershipNumber(n: number): string {
  return `MS-${String(n).padStart(6, "0")}`;
}
