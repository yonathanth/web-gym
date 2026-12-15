import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { addDays, businessToday, formatExpenseNumber, formatSantim, type expenseListQuerySchema, type ExpenseEntry, type expenseSchema } from "@gym/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.types.js";
import { CashService, expectedCash } from "../cash/cash.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { dbDate, isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { PostingLock } from "./posting.js";

const expenseInclude = {
  createdBy: { select: { id: true, fullName: true } },
  reverses: { select: { id: true, number: true } },
  reversedBy: { select: { id: true, number: true } },
} satisfies Prisma.ExpenseInclude;

type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

function toEntry(e: ExpenseRow): ExpenseEntry {
  return {
    id: e.id,
    number: formatExpenseNumber(e.number),
    date: isoDate(e.businessDate),
    category: e.category,
    description: e.description,
    amount: e.amount,
    method: e.method,
    reference: e.reference,
    payee: e.payee,
    fromDrawer: e.sessionId !== null,
    by: e.createdBy,
    createdAt: e.createdAt.toISOString(),
    reverses: e.reverses ? { id: e.reverses.id, number: formatExpenseNumber(e.reverses.number) } : null,
    reversedBy: e.reversedBy ? { id: e.reversedBy.id, number: formatExpenseNumber(e.reversedBy.number) } : null,
    reason: e.reason,
  };
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cash: CashService,
    private readonly posting: PostingLock,
  ) {}

  async list(query: z.output<typeof expenseListQuerySchema>): Promise<ExpenseEntry[]> {
    const to = query.to ?? businessToday();
    const from = query.from ?? addDays(to, -30);
    const rows = await this.prisma.expense.findMany({
      where: { businessDate: { gte: dbDate(from), lte: dbDate(to) }, ...(query.category ? { category: query.category } : {}) },
      include: expenseInclude,
      orderBy: [{ businessDate: "desc" }, { number: "desc" }],
      take: 1000,
    });
    return rows.map(toEntry);
  }

  async create(input: z.output<typeof expenseSchema>, auth: AuthContext): Promise<ExpenseEntry> {
    if (input.date > businessToday()) throw new BadRequestException({ message: "An expense can't be dated in the future.", code: "future_date" });
    const id = await this.prisma.$transaction(async (tx) => {
      await this.posting.forPosting(tx, input.date);
      let sessionId: string | null = null;
      if (input.fromDrawer) {
        if (input.date !== businessToday()) throw new BadRequestException({ message: "Cash from the drawer can only be recorded for today.", code: "drawer_date" });
        const drawer = await this.cash.requireOpen(tx, auth.user.id);
        const [d] = await tx.$queryRaw<{ opening_float: number }[]>`SELECT opening_float FROM cash_sessions WHERE id = ${drawer.id}::uuid`;
        const available = expectedCash(d!.opening_float, (await this.cash.totals([drawer.id], tx)).get(drawer.id)!);
        if (input.amount > available) throw new BadRequestException({ message: `The drawer only has ${formatSantim(available)} in cash.`, code: "insufficient_cash" });
        sessionId = drawer.id;
      }
      const row = await tx.expense.create({
        data: {
          businessDate: dbDate(input.date),
          category: input.category,
          description: input.description,
          amount: input.amount,
          method: input.method,
          reference: input.reference ?? null,
          payee: input.payee ?? null,
          sessionId,
          createdById: auth.user.id,
        },
      });
      await this.audit.record({ action: "expense.create", entityType: "expense", entityId: row.id, after: { number: formatExpenseNumber(row.number), ...input } }, tx);
      return row.id;
    });
    return toEntry(await this.prisma.expense.findUniqueOrThrow({ where: { id }, include: expenseInclude }));
  }

  async reverse(id: string, reason: string, auth: AuthContext): Promise<ExpenseEntry> {
    const today = businessToday();
    try {
      const reversalId = await this.prisma.$transaction(async (tx) => {
        await this.posting.forPosting(tx, today);
        const original = await tx.expense.findUnique({ where: { id }, include: { reversedBy: { select: { id: true } } } });
        if (!original) throw new NotFoundException({ message: "Expense not found.", code: "not_found" });
        if (original.reversesId) throw new BadRequestException({ message: "A reversal can't be reversed.", code: "is_reversal" });
        if (original.reversedBy) throw new ConflictException({ message: "This expense was already reversed.", code: "already_reversed" });
        const sessionId = original.sessionId && (await this.cash.lockOpenById(tx, original.sessionId)) ? original.sessionId : null;
        const row = await tx.expense.create({
          data: {
            businessDate: dbDate(today),
            category: original.category,
            description: `Reversal of ${formatExpenseNumber(original.number)}: ${original.description}`.slice(0, 200),
            amount: -original.amount,
            method: original.method,
            reference: original.reference,
            payee: original.payee,
            sessionId,
            reversesId: original.id,
            reason,
            createdById: auth.user.id,
          },
        });
        await this.audit.record({ action: "expense.reverse", entityType: "expense", entityId: original.id, meta: { reason, reversal: formatExpenseNumber(row.number), backToDrawer: sessionId !== null } }, tx);
        return row.id;
      });
      return toEntry(await this.prisma.expense.findUniqueOrThrow({ where: { id: reversalId }, include: expenseInclude }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException({ message: "This expense was already reversed.", code: "already_reversed" });
      }
      throw error;
    }
  }
}
