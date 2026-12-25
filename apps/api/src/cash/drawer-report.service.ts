import { ForbiddenException, Injectable } from "@nestjs/common";
import type { DrawerReport } from "@gym/shared";
import type { AuthContext } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { CashService } from "./cash.service.js";

@Injectable()
export class DrawerReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cash: CashService,
  ) {}

  async report(id: string, auth: AuthContext): Promise<DrawerReport> {
    const { movements: _movements, byMethod, ...drawer } = await this.cash.detail(id, auth);
    if (drawer.blind) throw new ForbiddenException({ message: "Close your drawer first. The report is available after the count.", code: "drawer_open" });

    const where = { sessionId: id };
    const amounts = { total: true, tax: true } as const;
    const [sales, credit, refunds, debits, collected, span, vat] = await Promise.all([
      this.prisma.sale.aggregate({ where, _count: { _all: true }, _sum: { ...amounts, discount: true } }),
      this.prisma.sale.aggregate({ where: { ...where, credit: true }, _count: { _all: true }, _sum: { total: true } }),
      this.prisma.refund.groupBy({ by: ["kind"], where, _count: { _all: true }, _sum: amounts }),
      this.prisma.debitNote.aggregate({ where, _count: { _all: true }, _sum: amounts }),
      this.prisma.saleReceipt.aggregate({ where, _count: { _all: true }, _sum: { total: true } }),
      this.prisma.sale.aggregate({ where, _min: { createdAt: true }, _max: { createdAt: true } }),
      this.prisma.$queryRaw<{ rate: number; net: bigint; tax: bigint; total: bigint }[]>`
        SELECT rate, sum(net)::bigint AS net, sum(tax)::bigint AS tax, sum(total)::bigint AS total FROM (
          SELECT l.tax_rate_bp AS rate, l.net, l.tax, l.total FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.session_id = ${id}::uuid
          UNION ALL
          SELECT l.tax_rate_bp, dl.net, dl.tax, dl.total FROM debit_note_lines dl JOIN debit_notes d ON d.id = dl.debit_note_id JOIN sale_lines l ON l.id = dl.sale_line_id WHERE d.session_id = ${id}::uuid
          UNION ALL
          SELECT l.tax_rate_bp, -rl.net, -rl.tax, -rl.total FROM refund_lines rl JOIN refunds r ON r.id = rl.refund_id JOIN sale_lines l ON l.id = rl.sale_line_id WHERE r.session_id = ${id}::uuid
        ) x GROUP BY rate ORDER BY rate DESC`,
    ]);
    const back = (kind: "refund" | "void") => {
      const row = refunds.find((r) => r.kind === kind);
      return { count: row?._count._all ?? 0, tax: row?._sum.tax ?? 0, total: row?._sum.total ?? 0 };
    };
    const refunded = back("refund");
    const voided = back("void");
    const debited = { count: debits._count._all, tax: debits._sum.tax ?? 0, total: debits._sum.total ?? 0 };
    const sold = { count: sales._count._all, discount: sales._sum.discount ?? 0, tax: sales._sum.tax ?? 0, total: sales._sum.total ?? 0 };
    return {
      kind: drawer.status === "open" ? "X" : "Z",
      drawer,
      sales: sold,
      creditSales: { count: credit._count._all, total: credit._sum.total ?? 0 },
      refunds: refunded,
      voids: voided,
      debitNotes: debited,
      creditCollected: { count: collected._count._all, total: collected._sum.total ?? 0 },
      net: sold.total + debited.total - refunded.total - voided.total,
      netTax: sold.tax + debited.tax - refunded.tax - voided.tax,
      vat: vat.map((v) => ({ rateBp: v.rate, net: Number(v.net), tax: Number(v.tax), total: Number(v.total) })),
      byMethod,
      firstSale: span._min.createdAt?.toISOString() ?? null,
      lastSale: span._max.createdAt?.toISOString() ?? null,
    };
  }
}
