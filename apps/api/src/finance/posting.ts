import { ConflictException, Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { dbDate } from "../members/status.js";

const DAY_CLOSE_LOCK = 7_310_002;

@Injectable()
export class PostingLock {
  // Postings take the lock shared and day close takes it exclusive, so a close never misses a sale that is still committing.
  async forPosting(tx: Prisma.TransactionClient, date: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(${DAY_CLOSE_LOCK})`;
    await this.assertOpen(tx, date);
  }

  async forClosing(tx: Prisma.TransactionClient) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DAY_CLOSE_LOCK})`;
  }

  async assertOpen(tx: Prisma.TransactionClient, date: string) {
    const closed = await tx.businessDay.findUnique({ where: { date: dbDate(date) }, select: { date: true } });
    if (closed) throw new ConflictException({ message: `${date} is closed. Nothing more can be posted to it.`, code: "day_closed" });
  }
}
