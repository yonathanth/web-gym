import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  businessToday,
  formatMemberNumber,
  periodEnd,
  readAmount,
  readDate,
  readGender,
  readPhone,
  serviceKey,
  type ImportNote,
  type ImportPreview,
  type ImportPreviewRow,
  type ImportSummary,
  type MemberImportEntry,
  type memberImportSchema,
  type PastInvoiceList,
} from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.types.js";
import { Prisma, type MembershipPlan } from "../generated/prisma/client.js";
import { dbDate, isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { randomToken } from "../security/crypto.service.js";

type Tx = Prisma.TransactionClient;
type Input = z.output<typeof memberImportSchema>;

const IMPORT_LOCK = 7_310_005;
const EARLIEST = "2000-01-01";
const SAMPLE = 10;

type Person = { id: string; existing: boolean; fullName: string; phone: string | null; gender: "female" | "male" | null; joined: string };
type PlannedMembership = { id: string; person: Person; plan: MembershipPlan; price: number; startDate: string; endDate: string };
type PlannedInvoice = { person: Person; membershipId: string | null; number: string | null; date: string; service: string; amount: number | null };
type Plan = { people: Person[]; memberships: PlannedMembership[]; invoices: PlannedInvoice[]; errors: ImportNote[]; warnings: ImportNote[]; sample: ImportPreviewRow[] };

const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const personKey = (name: string, phone: string | null) => `${nameKey(name)}|${phone ?? ""}`;
const unnumbered = (personId: string, date: string, service: string, amount: number | null) => `${personId}|${date}|${serviceKey(service)}|${amount}`;
const midday = (iso: string) => new Date(`${iso}T09:00:00Z`);

@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async plan(tx: Tx, input: Input): Promise<Plan> {
    const today = businessToday();
    const planIds = [...new Set(Object.values(input.plans).filter((id) => id !== null))];
    const plans = new Map((await tx.membershipPlan.findMany({ where: { id: { in: planIds } } })).map((p) => [p.id, p]));
    if (plans.size !== planIds.length) throw new BadRequestException({ message: "One of the chosen plans no longer exists.", code: "unknown_plan" });
    const planFor = new Map(Object.entries(input.plans).map(([service, id]) => [serviceKey(service), id ? plans.get(id)! : null]));

    const known = await tx.member.findMany({ select: { id: true, fullName: true, phone: true, createdAt: true, pastInvoices: { select: { number: true, date: true, service: true, amount: true } }, ownedMemberships: { where: { state: { not: "cancelled" } }, select: { planId: true, startDate: true } } } });
    const byKey = new Map<string, Person>();
    const usedInvoices = new Set<string>();
    const usedPeriods = new Set<string>();
    for (const m of known) {
      byKey.set(personKey(m.fullName, m.phone ? (readPhone(m.phone) ?? m.phone) : null), { id: m.id, existing: true, fullName: m.fullName, phone: m.phone, gender: null, joined: businessToday(m.createdAt) });
      for (const x of m.ownedMemberships) usedPeriods.add(`${m.id}|${x.planId}|${isoDate(x.startDate)}`);
      for (const i of m.pastInvoices) usedInvoices.add(i.number ? `${m.id}|${i.number}` : unnumbered(m.id, isoDate(i.date), i.service, i.amount));
    }
    const phoneOwner = new Map([...byKey.values()].flatMap((p) => (p.phone ? [[readPhone(p.phone) ?? p.phone, p.fullName] as const] : [])));
    const invoiceOwner = new Map<string, string>();
    const people = new Map<string, Person>();
    const out: Plan = { people: [], memberships: [], invoices: [], errors: [], warnings: [], sample: [] };

    for (const r of input.rows) {
      const note = (message: string): ImportNote => ({ row: r.row, name: r.fullName, message });
      const problems: string[] = [];
      const warnings: string[] = [];
      const date = (text: string, label: string, futureOk = false) => {
        if (!text) return null;
        const iso = readDate(text, input.dateFormat);
        if (!iso) problems.push(`${label} "${text}" isn't a date in the chosen format.`);
        else if (iso < EARLIEST || (!futureOk && iso > today)) problems.push(`${label} "${text}" reads as ${iso}. Check the date format.`);
        return iso;
      };
      if (r.fullName.length < 2 || r.fullName.length > 100) problems.push("The name is missing or too long.");
      const registered = date(r.registeredOn, "Registration date");
      const started = date(r.startDate, "Start date", true);
      const ended = date(r.endDate, "End date", true);
      const invoiced = date(r.invoiceDate, "Invoice date");
      const joined = [registered ?? started ?? invoiced, today].filter((d) => d !== null).sort()[0]!;
      if (!r.registeredOn && !r.startDate && !r.invoiceDate) problems.push("There is no date.");
      const amount = r.amount ? readAmount(r.amount) : null;
      if (r.amount && amount === null) problems.push(`The amount "${r.amount}" isn't a number.`);
      if (r.invoiceNumber.length > 60) problems.push("The invoice number is too long.");
      const phone = r.phone ? readPhone(r.phone) : null;
      if (r.phone && !phone) warnings.push(`Phone "${r.phone}" isn't a valid number, so it is left out.`);

      const plan = r.service ? planFor.get(serviceKey(r.service)) : null;
      const startDate = started ?? registered ?? invoiced;
      const endDate = plan && startDate ? (ended ?? periodEnd(startDate, plan.durationValue, plan.durationUnit)) : null;
      if (startDate && endDate && endDate < startDate) problems.push("It ends before it starts.");

      const key = personKey(r.fullName, phone);
      const found = byKey.get(key);
      if (found && r.invoiceNumber && usedInvoices.has(`${found.id}|${r.invoiceNumber}`)) problems.push(`Invoice ${r.invoiceNumber} is already recorded for this person.`);
      if (found && plan && startDate && usedPeriods.has(`${found.id}|${plan.id}|${startDate}`)) problems.push(`${plan.name} from ${startDate} is already recorded for this person.`);
      const paidOn = [invoiced ?? started ?? joined, today].sort()[0]!;
      const service = r.service || plan?.name || "";
      if (found && !r.invoiceNumber && amount && usedInvoices.has(unnumbered(found.id, paidOn, service, amount))) problems.push(`The same payment on ${paidOn} is already recorded for this person.`);
      if (problems.length) {
        out.errors.push(note(problems.join(" ")));
        continue;
      }

      const person: Person = found ?? { id: randomUUID(), existing: false, fullName: r.fullName, phone, gender: readGender(r.gender), joined };
      if (!person.existing && joined < person.joined) person.joined = joined;
      byKey.set(key, person);
      people.set(person.id, person);
      const samePhone = phone ? phoneOwner.get(phone) : undefined;
      if (samePhone && nameKey(samePhone) !== nameKey(r.fullName)) warnings.push(`Same phone as ${samePhone}. Both are kept as separate people.`);
      if (phone && !samePhone) phoneOwner.set(phone, r.fullName);

      const membership = plan && startDate && endDate ? { id: randomUUID(), person, plan, price: amount ?? plan.price, startDate, endDate } : null;
      if (membership) {
        out.memberships.push(membership);
        usedPeriods.add(`${person.id}|${membership.plan.id}|${membership.startDate}`);
      }
      if (!r.invoiceNumber && amount) {
        usedInvoices.add(unnumbered(person.id, paidOn, service, amount));
        out.invoices.push({ person, membershipId: membership?.id ?? null, number: null, date: paidOn, service, amount });
      }
      if (r.invoiceNumber) {
        const other = invoiceOwner.get(r.invoiceNumber);
        if (other && other !== person.id) warnings.push(`Invoice ${r.invoiceNumber} is also used for someone else.`);
        invoiceOwner.set(r.invoiceNumber, person.id);
        usedInvoices.add(`${person.id}|${r.invoiceNumber}`);
        if (amount === null) warnings.push(`Invoice ${r.invoiceNumber} has no amount.`);
        out.invoices.push({ person, membershipId: membership?.id ?? null, number: r.invoiceNumber, date: paidOn, service, amount });
      }
      if (warnings.length) out.warnings.push(note(warnings.join(" ")));
      if (out.sample.length < SAMPLE) {
        out.sample.push({ row: r.row, fullName: person.fullName, phone, joined, plan: plan?.name ?? null, startDate: membership?.startDate ?? null, endDate: membership?.endDate ?? null, invoiceNumber: r.invoiceNumber || null, amount });
      }
    }
    out.people = [...people.values()].sort((a, b) => (a.joined < b.joined ? -1 : a.joined > b.joined ? 1 : 0));
    return out;
  }

  private summarize(p: Plan): ImportSummary {
    const today = businessToday();
    const added = p.people.filter((x) => !x.existing);
    const dates = [...added.map((x) => x.joined), ...p.invoices.map((i) => i.date)].sort();
    return {
      newMembers: added.length,
      existingMembers: p.people.length - added.length,
      memberships: p.memberships.length,
      activeMemberships: p.memberships.filter((m) => m.startDate <= today && today <= m.endDate).length,
      invoices: p.invoices.length,
      invoiceTotal: p.invoices.reduce((a, i) => a + (i.amount ?? 0), 0),
      firstDate: dates[0] ?? null,
      lastDate: dates.at(-1) ?? null,
    };
  }

  async preview(input: Input): Promise<ImportPreview> {
    const p = await this.plan(this.prisma, input);
    return { summary: this.summarize(p), errors: p.errors, warnings: p.warnings, sample: p.sample };
  }

  async run(input: Input, auth: AuthContext): Promise<MemberImportEntry> {
    const id = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${IMPORT_LOCK})`;
        const p = await this.plan(tx, input);
        if (p.errors.length && !input.skipInvalid) throw new BadRequestException({ message: `${p.errors.length} rows have problems. Fix them in the file or choose to skip them.`, code: "invalid_rows" });
        if (!p.people.length) throw new BadRequestException({ message: "There is nothing to import.", code: "nothing_to_import" });
        const summary = this.summarize(p);
        const { id: importId } = await tx.memberImport.create({ data: { fileName: input.fileName, summary, createdById: auth.user.id } });
        const createdById = auth.user.id;
        await tx.member.createMany({
          data: p.people.filter((x) => !x.existing).map((x) => ({ id: x.id, fullName: x.fullName, phone: x.phone, gender: x.gender, cardToken: randomToken(18), createdAt: midday(x.joined), createdById, importId })),
        });
        await tx.membership.createMany({
          data: p.memberships.map((m) => ({
            id: m.id, planId: m.plan.id, ownerId: m.person.id, state: "active" as const, planName: m.plan.name, kind: m.plan.kind, maxMembers: m.plan.maxMembers, access: m.plan.access, price: m.price,
            maxFreezeDays: m.plan.maxFreezeDays, startDate: dbDate(m.startDate), endDate: dbDate(m.endDate), activatedAt: midday(m.startDate), createdAt: midday(m.startDate), createdById, importId,
          })),
        });
        await tx.membershipMember.createMany({ data: p.memberships.map((m) => ({ membershipId: m.id, memberId: m.person.id, addedAt: midday(m.startDate) })) });
        await tx.pastInvoice.createMany({ data: p.invoices.map((i) => ({ importId, memberId: i.person.id, membershipId: i.membershipId, number: i.number, date: dbDate(i.date), service: i.service, amount: i.amount })) });
        await this.audit.record({ action: "import.members", entityType: "member_import", entityId: importId, after: { fileName: input.fileName, ...summary, skipped: p.errors.length } }, tx);
        return importId;
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    return this.get(id);
  }

  async undo(id: string): Promise<MemberImportEntry> {
    const entry = await this.get(id);
    if (entry.undoneAt) throw new BadRequestException({ message: "This import was already removed.", code: "already_undone" });
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const { count } = await tx.memberImport.updateMany({ where: { id, undoneAt: null }, data: { undoneAt: new Date() } });
          if (!count) throw new ConflictException({ message: "This import was already removed.", code: "already_undone" });
          await tx.pastInvoice.deleteMany({ where: { importId: id } });
          await tx.membershipMember.deleteMany({ where: { membership: { importId: id }, member: { OR: [{ importId: id }, { ownedMemberships: { some: { importId: id } } }] } } });
          await tx.membership.deleteMany({ where: { importId: id } });
          await tx.member.deleteMany({ where: { importId: id } });
          await this.audit.record({ action: "import.undo", entityType: "member_import", entityId: id, before: { fileName: entry.fileName, ...entry.summary } }, tx);
        },
        { timeout: 60_000 },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
        throw new ConflictException({ message: "Some of these members already have new sales, memberships or visits, so the import can't be removed any more.", code: "in_use" });
      }
      throw e;
    }
    return this.get(id);
  }

  private async get(id: string): Promise<MemberImportEntry> {
    const row = await this.prisma.memberImport.findUnique({ where: { id }, include: { createdBy: { select: { fullName: true } } } });
    if (!row) throw new NotFoundException({ message: "Import not found.", code: "not_found" });
    return toEntry(row);
  }

  async list(): Promise<MemberImportEntry[]> {
    const rows = await this.prisma.memberImport.findMany({ include: { createdBy: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 50 });
    return rows.map(toEntry);
  }

  async pastInvoices(search?: string): Promise<PastInvoiceList> {
    const where: Prisma.PastInvoiceWhereInput = search
      ? { OR: [{ number: { contains: search, mode: "insensitive" } }, { member: { fullName: { contains: search, mode: "insensitive" } } }, { member: { phone: { contains: search.replace(/\s/g, "") } } }] }
      : {};
    const [rows, all] = await Promise.all([
      this.prisma.pastInvoice.findMany({ where, include: { member: { select: { id: true, fullName: true, memberNumber: true } } }, orderBy: [{ date: "desc" }, { number: { sort: "desc", nulls: "last" } }], take: 500 }),
      this.prisma.pastInvoice.aggregate({ where, _count: { _all: true }, _sum: { amount: true } }),
    ]);
    return {
      entries: rows.map((i) => ({ id: i.id, number: i.number, date: isoDate(i.date), service: i.service, amount: i.amount, member: { ...i.member, memberNumber: formatMemberNumber(i.member.memberNumber) } })),
      count: all._count._all,
      total: all._sum.amount ?? 0,
    };
  }
}

function toEntry(row: { id: string; fileName: string; createdAt: Date; undoneAt: Date | null; summary: Prisma.JsonValue; createdBy: { fullName: string } }): MemberImportEntry {
  return { id: row.id, fileName: row.fileName, createdAt: row.createdAt.toISOString(), by: row.createdBy.fullName, undoneAt: row.undoneAt?.toISOString() ?? null, summary: row.summary as unknown as ImportSummary };
}
