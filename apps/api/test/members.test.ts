import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { addDays, businessToday, type MemberStats, type MemberSummary } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DayPassesService } from "../src/members/day-passes.service.js";
import { MembershipsService } from "../src/members/memberships.service.js";
import { dbDate } from "../src/members/status.js";
import type { PrismaService } from "../src/prisma/prisma.service.js";
import { Client, createApp, createUser, ensureRole, setCheckIn } from "./helpers.js";

const PASSWORD = "Strong-Member-Pass-31";

describe("memberships, day passes and check-in", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let desk: Client;
  let memberships: MembershipsService;
  let passes: DayPassesService;
  const today = businessToday();

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    memberships = app.get(MembershipsService);
    passes = app.get(DayPassesService);
    await setCheckIn(app, true);
    await ensureRole(prisma, "Member desk", ["catalog.view", "catalog.manage", "members.view", "members.manage", "checkin.operate"]);
    await ensureRole(prisma, "Door only", ["checkin.operate"]);
    await createUser(prisma, { email: "desk@example.com", fullName: "Meron Tesfaye", password: PASSWORD, roleNames: ["Member desk"] });
    desk = new Client(app);
    await desk.post("/auth/login", { email: "desk@example.com", password: PASSWORD });
  });

  afterAll(() => app.close());

  const pay = (id: string) => prisma.$transaction((tx) => memberships.activate(tx, id, randomUUID()));

  async function plan(body: Record<string, unknown>) {
    const res = await desk.post("/catalog/plans", { durationValue: 1, durationUnit: "month", price: 250_000, access: ["gym"], ...body });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }

  async function member(fullName: string) {
    const res = await desk.post("/members", { fullName, phone: "+251911000000" });
    expect(res.status).toBe(201);
    return res.body as { id: string; memberNumber: string };
  }

  async function sell(planId: string, ownerId: string, memberIds: string[] = []) {
    const res = await desk.post("/memberships", { planId, ownerId, memberIds, startDate: today });
    expect(res.status).toBe(201);
    return res.body as { id: string; status: string; endDate: string };
  }

  const checkIn = (body: Record<string, unknown>) => desk.post("/check-ins", { area: "gym", ...body });

  it("counts members by where they stand and lists each group", async () => {
    const stats = async () => (await desk.get("/members/stats")).body as MemberStats;
    const before = await stats();
    const p = await plan({ name: "Counted plan", kind: "single" });
    const [none, unpaid, active, expired, gone] = await Promise.all(["None", "Unpaid", "Paid", "Lapsed", "Gone"].map((n) => member(`Count ${n}`)));
    await sell(p.id, unpaid!.id);
    await pay((await sell(p.id, active!.id)).id);
    const old = await sell(p.id, expired!.id);
    await pay(old.id);
    await prisma.membership.update({ where: { id: old.id }, data: { startDate: dbDate(addDays(today, -40)), endDate: dbDate(addDays(today, -10)) } });
    await desk.post(`/members/${gone!.id}/archive`);

    const after = await stats();
    const added = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v - before[k as keyof MemberStats]]));
    expect(added).toEqual({ total: 4, archived: 1, active: 1, frozen: 0, scheduled: 0, pending_payment: 1, expired: 1, none: 1 });
    for (const [group, m] of [["none", none], ["pending_payment", unpaid], ["active", active], ["expired", expired]] as const) {
      const listed = (await desk.get(`/members?membership=${group}`)).body as MemberSummary[];
      expect(listed).toHaveLength(after[group]);
      expect(listed.map((x) => x.id)).toContain(m!.id);
    }
  });

  it("validates plans", async () => {
    expect((await desk.post("/catalog/plans", { name: "Bad group", kind: "group", maxMembers: 1, durationValue: 1, durationUnit: "month", price: 1, access: ["gym"] })).status).toBe(400);
    expect((await desk.post("/catalog/plans", { name: "No access", kind: "single", durationValue: 1, durationUnit: "month", price: 1, access: [] })).status).toBe(400);
  });

  it("only admits paid, current memberships to the areas they cover", async () => {
    const monthly = await plan({ name: "Monthly gym", kind: "single" });
    const abebe = await member("Abebe Bikila");
    const ms = await sell(monthly.id, abebe.id);
    expect(ms.status).toBe("pending_payment");

    const unpaid = await checkIn({ memberId: abebe.id });
    expect(unpaid.body).toMatchObject({ allowed: false, message: "Membership is waiting for payment" });

    await pay(ms.id);
    const first = await checkIn({ memberId: abebe.id });
    expect(first.body).toMatchObject({ allowed: true, warning: null });
    expect(first.body.membership.daysLeft).toBeGreaterThan(27);

    const again = await checkIn({ memberId: abebe.id });
    expect(again.body.allowed).toBe(true);
    expect(again.body.warning).toMatch(/Already checked in today/);

    const spa = await desk.post("/check-ins", { area: "spa", memberId: abebe.id });
    expect(spa.body).toMatchObject({ allowed: false, message: "Membership doesn't include the spa" });

    await prisma.membership.update({ where: { id: ms.id }, data: { startDate: dbDate(addDays(today, -31)), endDate: dbDate(addDays(today, -1)) } });
    const expired = await checkIn({ memberId: abebe.id });
    expect(expired.body.allowed).toBe(false);
    expect(expired.body.message).toMatch(/^Membership expired on/);
  });

  it("checks in by member card and number, and retires replaced cards", async () => {
    const yearly = await plan({ name: "Yearly all access", kind: "single", durationUnit: "year", access: ["gym", "spa"] });
    const tirunesh = await member("Tirunesh Dibaba");
    await pay((await sell(yearly.id, tirunesh.id)).id);

    const card = await prisma.member.findUniqueOrThrow({ where: { id: tirunesh.id } });
    expect((await checkIn({ scan: `GYMM1:${card.cardToken}` })).body).toMatchObject({ allowed: true, member: { id: tirunesh.id } });
    expect((await desk.post("/check-ins", { area: "spa", scan: tirunesh.memberNumber })).body.allowed).toBe(true);

    const cardRes = await desk.get(`/members/${tirunesh.id}/card`);
    expect(cardRes.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    await desk.post(`/members/${tirunesh.id}/card/reissue`);
    const old = await checkIn({ scan: `GYMM1:${card.cardToken}` });
    expect(old.body).toMatchObject({ allowed: false, message: "Card not recognised. It may have been replaced." });
  });

  it("shares group memberships up to the plan limit", async () => {
    const family = await plan({ name: "Family of three", kind: "group", maxMembers: 3 });
    const [a, b, c, d] = await Promise.all(["Haile Gebre", "Derartu Tulu", "Kenenisa Bekele", "Almaz Ayana"].map(member));
    expect((await desk.post("/memberships", { planId: family.id, ownerId: a!.id, memberIds: [b!.id, c!.id, d!.id], startDate: today })).body.code).toBe("too_many_members");

    const ms = await sell(family.id, a!.id, [b!.id]);
    await pay(ms.id);
    expect((await desk.post(`/memberships/${ms.id}/members`, { memberId: c!.id })).status).toBe(200);
    expect((await desk.post(`/memberships/${ms.id}/members`, { memberId: d!.id })).body.code).toBe("membership_full");
    expect((await checkIn({ memberId: c!.id })).body.allowed).toBe(true);

    expect((await desk.delete(`/memberships/${ms.id}/members/${a!.id}`)).body.code).toBe("owner_seat");
    await desk.delete(`/memberships/${ms.id}/members/${c!.id}`);
    expect((await checkIn({ memberId: c!.id })).body).toMatchObject({ allowed: false, message: "No membership" });
  });

  it("freezes extend the membership and block entry until ended", async () => {
    const flex = await plan({ name: "Monthly with freeze", kind: "single", maxFreezeDays: 10 });
    const sara = await member("Sara Haile");
    const ms = await sell(flex.id, sara.id);
    expect((await desk.post(`/memberships/${ms.id}/freezes`, { startDate: today, days: 3, reason: "Travel" })).body.code).toBe("not_paid");
    await pay(ms.id);
    const before = (await desk.get(`/memberships/${ms.id}`)).body;

    const frozen = await desk.post(`/memberships/${ms.id}/freezes`, { startDate: today, days: 4, reason: "Travel" });
    expect(frozen.body.status).toBe("frozen");
    expect(frozen.body.endDate).toBe(addDays(before.endDate, 4));
    expect((await checkIn({ memberId: sara.id })).body.message).toMatch(/^Membership is frozen until/);

    expect((await desk.post(`/memberships/${ms.id}/freezes`, { startDate: addDays(today, 10), days: 7, reason: "More" })).body.code).toBe("freeze_limit");

    const ended = await desk.post(`/memberships/${ms.id}/freezes/${frozen.body.freezes[0].id}/end`);
    expect(ended.body).toMatchObject({ status: "active", endDate: before.endDate, freezeDaysUsed: 0 });
    expect((await checkIn({ memberId: sara.id })).body.allowed).toBe(true);
  });

  it("starts the clock at payment when paid after the planned start", async () => {
    const p = await plan({ name: "Late payer plan", kind: "single" });
    const late = await member("Late Payer");
    const ms = await sell(p.id, late.id);
    await prisma.membership.update({ where: { id: ms.id }, data: { startDate: dbDate(addDays(today, -5)), endDate: dbDate(addDays(ms.endDate, -5)) } });
    const activated = await pay(ms.id);
    expect(activated.startDate.toISOString().slice(0, 10)).toBe(today);
    expect(activated.endDate.toISOString().slice(0, 10)).toBe(ms.endDate);
  });

  it("cancelled memberships stop working", async () => {
    const p = await plan({ name: "Cancel me", kind: "single" });
    const m = await member("Cancel Person");
    const ms = await sell(p.id, m.id);
    await pay(ms.id);
    expect((await desk.post(`/memberships/${ms.id}/cancel`, { reason: "Moved away" })).body.status).toBe("cancelled");
    expect((await checkIn({ memberId: m.id })).body.message).toBe("Membership was cancelled");
  });

  it("redeems day passes once, in the right area, even under concurrency", async () => {
    const spaPass = await desk.post("/catalog/pass-types", { name: "Spa day", area: "spa", price: 80_000 });
    expect(spaPass.status).toBe(201);
    const pass = await prisma.$transaction((tx) => passes.issue(tx, { productId: spaPass.body.id, saleId: null, holderName: "Walk-in" }));

    expect((await checkIn({ scan: pass.code })).body).toMatchObject({ allowed: false, message: "This pass is for the spa" });
    const results = await Promise.all(Array.from({ length: 5 }, () => desk.post("/check-ins", { area: "spa", scan: pass.code.toLowerCase().replace("-", "") })));
    expect(results.filter((r) => r.body.allowed)).toHaveLength(1);
    expect(results.filter((r) => r.body.message === "This pass has already been used")).toHaveLength(4);

    expect((await checkIn({ scan: "ZZZZ-ZZZZ" })).body.message).toBe("Pass code not recognised");
  });

  it("keeps an unchangeable check-in log with daily stats", async () => {
    const stats = (await desk.get("/check-ins/stats")).body;
    expect(stats.total).toBeGreaterThan(0);
    expect(stats.denied).toBeGreaterThan(0);
    expect(stats.byHour).toHaveLength(24);
    expect((await desk.get("/check-ins?result=denied")).body.every((c: { allowed: boolean }) => !c.allowed)).toBe(true);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM check_ins`)).rejects.toThrow(/append-only/);
  });

  it("limits door staff to checking people in", async () => {
    await createUser(prisma, { email: "doorstaff@example.com", fullName: "Yonas Kebede", password: PASSWORD, roleNames: ["Door only"] });
    const door = new Client(app);
    await door.post("/auth/login", { email: "doorstaff@example.com", password: PASSWORD });
    const someone = (await desk.get("/members")).body[0];
    expect((await door.post("/check-ins", { area: "gym", memberId: someone.id })).status).toBe(200);
    expect((await door.post("/members", { fullName: "Not Allowed" })).status).toBe(403);
    expect((await door.post("/catalog/plans", { name: "x", kind: "single", durationValue: 1, durationUnit: "day", price: 1, access: ["gym"] })).status).toBe(403);
  });
});
