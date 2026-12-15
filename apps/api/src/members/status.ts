import { businessToday, daysBetween, type MembershipStatus } from "@gym/shared";

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const dbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

export type FreezeLike = { startDate: Date; endDate: Date; endedEarlyAt: Date | null };
export type MembershipLike = { state: "pending_payment" | "active" | "cancelled"; startDate: Date; endDate: Date; freezes: FreezeLike[] };

export function freezeDays(f: FreezeLike): number {
  if (f.endedEarlyAt && businessToday(f.endedEarlyAt) <= isoDate(f.startDate)) return 0;
  return daysBetween(isoDate(f.startDate), isoDate(f.endDate)) + 1;
}

export function activeFreeze(m: MembershipLike, today: string): FreezeLike | undefined {
  return m.freezes.find((f) => freezeDays(f) > 0 && isoDate(f.startDate) <= today && today <= isoDate(f.endDate));
}

export function membershipStatus(m: MembershipLike, today = businessToday()): MembershipStatus {
  if (m.state === "cancelled") return "cancelled";
  if (m.state === "pending_payment") return "pending_payment";
  if (today > isoDate(m.endDate)) return "expired";
  if (today < isoDate(m.startDate)) return "scheduled";
  if (activeFreeze(m, today)) return "frozen";
  return "active";
}

export function daysLeft(m: MembershipLike, today = businessToday()): number | null {
  const status = membershipStatus(m, today);
  if (status !== "active" && status !== "frozen" && status !== "scheduled") return null;
  return daysBetween(today, isoDate(m.endDate)) + 1;
}
