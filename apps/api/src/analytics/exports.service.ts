import { Injectable } from "@nestjs/common";
import { businessToday, EXPENSE_CATEGORIES, formatExpenseNumber, formatMemberNumber, PAYMENT_METHODS, REPORT_EXPORTS, type PaymentMethod, type ReportExport } from "@gym/shared";
import { AuditService } from "../audit/audit.service.js";
import { isoDate } from "../members/status.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { AnalyticsService } from "./analytics.service.js";
import { workbook, type Cell, type Sheet } from "../common/xlsx.js";

const METHODS = Object.keys(PAYMENT_METHODS) as PaymentMethod[];
const m = (santim: number): Cell => ({ money: santim });

@Injectable()
export class ExportsService {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async report(report: ReportExport, from: string, to: string): Promise<{ filename: string; body: Buffer }> {
    const { businessName } = await this.settings.getPublic();
    const subtitle = `${businessName} · ${from} to ${to} · amounts in ETB · generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
    const sheets = await this.sheets(report, from, to, subtitle);
    await this.audit.record({ action: "export.report", entityType: "report", entityId: report, after: { report, from, to } });
    return { filename: `${report}-${from}-to-${to}.xlsx`, body: workbook(sheets) };
  }

  private async sheets(report: ReportExport, from: string, to: string, subtitle: string): Promise<Sheet[]> {
    const title = `${REPORT_EXPORTS[report]} report`;
    switch (report) {
      case "daily": {
        const d = await this.analytics.daily(from, to);
        const row = (r: (typeof d.rows)[number] | typeof d.totals): Cell[] => [
          r.saleCount, m(r.gross), m(r.discount), m(r.sales), m(r.refunds), m(r.net), m(r.tax), m(r.netExTax), m(r.cost), m(r.grossProfit),
          ...METHODS.map((k) => m(r.payments[k])), m(r.expenses), m(r.past),
        ];
        return [
          {
            name: "Daily sales",
            title,
            subtitle,
            columns: [
              { header: "Date", width: 12 }, { header: "Closed", width: 8 }, { header: "Sales" }, { header: "Gross" }, { header: "Discounts" },
              { header: "Sales total" }, { header: "Refunds" }, { header: "Net (incl. VAT)" }, { header: "VAT" }, { header: "Net excl. VAT" },
              { header: "Cost of goods" }, { header: "Gross profit" }, ...METHODS.map((k) => ({ header: PAYMENT_METHODS[k] })), { header: "Expenses" }, { header: "Past payments" },
            ],
            rows: d.rows.map((r) => [r.date, r.closed ? "Yes" : "No", ...row(r)]),
            totals: ["Total", "", ...row(d.totals)],
          },
        ];
      }
      case "vat": {
        const v = await this.analytics.vat(from, to);
        return [
          {
            name: "VAT",
            title,
            subtitle,
            columns: [{ header: "VAT rate" }, { header: "Taxable amount" }, { header: "VAT" }, { header: "Total incl. VAT" }],
            rows: v.byRate.map((r) => [{ percent: r.rateBp / 10_000 }, m(r.net), m(r.tax), m(r.total)]),
            totals: ["Total", m(v.totals.net), m(v.totals.tax), m(v.totals.total)],
          },
        ];
      }
      case "products": {
        const rows = await this.analytics.products(from, to);
        const sum = (k: "net" | "tax" | "total" | "cost" | "margin") => rows.reduce((a, r) => a + r[k], 0);
        return [
          {
            name: "Products",
            title,
            subtitle,
            columns: [
              { header: "SKU" }, { header: "Product", width: 30 }, { header: "Category", width: 18 }, { header: "Qty sold" }, { header: "Net excl. VAT" },
              { header: "VAT" }, { header: "Total" }, { header: "Cost" }, { header: "Margin" }, { header: "Margin %" },
            ],
            rows: rows.map((r) => [r.sku, r.name, r.category ?? "", r.quantity, m(r.net), m(r.tax), m(r.total), m(r.cost), m(r.margin), r.net ? { percent: r.margin / r.net } : null]),
            totals: ["Total", "", "", rows.reduce((a, r) => a + r.quantity, 0), m(sum("net")), m(sum("tax")), m(sum("total")), m(sum("cost")), m(sum("margin")), null],
          },
        ];
      }
      case "categories": {
        const rows = await this.analytics.categories(from, to);
        const sum = (k: "net" | "tax" | "total" | "cost") => rows.reduce((a, r) => a + r[k], 0);
        return [
          {
            name: "Categories",
            title,
            subtitle,
            columns: [{ header: "Category", width: 24 }, { header: "Qty" }, { header: "Net excl. VAT" }, { header: "VAT" }, { header: "Total" }, { header: "Cost" }],
            rows: rows.map((r) => [r.label, r.quantity, m(r.net), m(r.tax), m(r.total), m(r.cost)]),
            totals: ["Total", "", m(sum("net")), m(sum("tax")), m(sum("total")), m(sum("cost"))],
          },
        ];
      }
      case "staff": {
        const rows = await this.analytics.staff(from, to);
        return [
          {
            name: "Staff",
            title,
            subtitle,
            columns: [{ header: "Staff", width: 24 }, { header: "Sales" }, { header: "Sales total" }, { header: "Refunds given" }, { header: "Net" }],
            rows: rows.map((r) => [r.user.fullName, r.saleCount, m(r.sales), m(r.refunds), m(r.net)]),
            totals: ["Total", rows.reduce((a, r) => a + r.saleCount, 0), m(rows.reduce((a, r) => a + r.sales, 0)), m(rows.reduce((a, r) => a + r.refunds, 0)), m(rows.reduce((a, r) => a + r.net, 0))],
          },
        ];
      }
      case "expenses": {
        const rows = await this.prisma.expense.findMany({
          where: { businessDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
          orderBy: { number: "asc" },
          include: { createdBy: { select: { fullName: true } }, reverses: { select: { number: true } } },
        });
        return [
          {
            name: "Expenses",
            title,
            subtitle,
            columns: [
              { header: "No." }, { header: "Date" }, { header: "Category", width: 18 }, { header: "Description", width: 32 }, { header: "Payee", width: 20 },
              { header: "Method" }, { header: "Reference", width: 16 }, { header: "Amount" }, { header: "Reverses" }, { header: "Recorded by", width: 20 },
            ],
            rows: rows.map((e) => [
              formatExpenseNumber(e.number), isoDate(e.businessDate), EXPENSE_CATEGORIES[e.category], e.description, e.payee ?? "",
              PAYMENT_METHODS[e.method], e.reference ?? "", m(e.amount), e.reverses ? formatExpenseNumber(e.reverses.number) : "", e.createdBy.fullName,
            ]),
            totals: ["Total", "", "", "", "", "", "", m(rows.reduce((a, e) => a + e.amount, 0)), "", ""],
          },
        ];
      }
      case "memberships": {
        const r = await this.analytics.memberships(from, to, 30);
        return [
          {
            name: "Summary",
            title,
            subtitle,
            columns: [{ header: "Measure", width: 34 }, { header: "Value" }],
            rows: [
              ["Active memberships today", r.activeNow],
              ["Active members today (incl. group seats)", r.activeMembersNow],
              ["Active at start of range", r.activeAtStart],
              ["Sold in range", r.sold],
              ["  New members", r.newMembers],
              ["  Renewals", r.renewals],
              ["Expired in range", r.expired],
              ["Expired without renewal", r.churned],
              ["Churn rate", r.churnRate === null ? null : { percent: r.churnRate }],
            ],
          },
          {
            name: "By plan",
            title: "Membership sales by plan",
            subtitle,
            columns: [{ header: "Plan", width: 28 }, { header: "Sold" }, { header: "Refunded" }, { header: "Net total" }],
            rows: r.byPlan.map((p) => [p.planName, p.sold, p.refunded, m(p.total)]),
            totals: ["Total", r.byPlan.reduce((a, p) => a + p.sold, 0), r.byPlan.reduce((a, p) => a + p.refunded, 0), m(r.byPlan.reduce((a, p) => a + p.total, 0))],
          },
          {
            name: "Expiring",
            title: `Expiring in the next ${r.expiringDays} days without renewal`,
            subtitle,
            columns: [{ header: "Membership" }, { header: "Member no." }, { header: "Member", width: 26 }, { header: "Phone", width: 16 }, { header: "Plan", width: 24 }, { header: "Ends" }, { header: "Days left" }],
            rows: r.expiring.map((e) => [e.number, e.owner.memberNumber, e.owner.fullName, e.owner.phone ?? "", e.planName, e.endDate, e.daysLeft]),
          },
        ];
      }
    }
  }

  async members(): Promise<{ filename: string; body: Buffer }> {
    const today = businessToday();
    const { businessName } = await this.settings.getPublic();
    const members = await this.prisma.member.findMany({
      where: { archivedAt: null },
      orderBy: { memberNumber: "asc" },
      include: {
        seats: {
          where: { removedAt: null, membership: { state: "active" } },
          include: { membership: { select: { planName: true, startDate: true, endDate: true } } },
        },
      },
    });
    const rows: Cell[][] = members.map((x) => {
      const current = x.seats.map((s) => s.membership).filter((ms) => isoDate(ms.startDate) <= today && isoDate(ms.endDate) >= today).sort((a, b) => b.endDate.getTime() - a.endDate.getTime())[0];
      const last = x.seats.map((s) => s.membership).sort((a, b) => b.endDate.getTime() - a.endDate.getTime())[0];
      return [
        formatMemberNumber(x.memberNumber),
        x.fullName,
        x.phone ?? "",
        x.gender ?? "",
        x.dateOfBirth ? isoDate(x.dateOfBirth) : "",
        x.emergencyName ?? "",
        x.emergencyPhone ?? "",
        current ? current.planName : "",
        last ? isoDate(last.endDate) : "",
        isoDate(x.createdAt),
      ];
    });
    await this.audit.record({ action: "export.members", entityType: "member", after: { count: members.length } });
    return {
      filename: `members-${today}.xlsx`,
      body: workbook([
        {
          name: "Members",
          title: "Members",
          subtitle: `${businessName} · ${members.length} members · exported ${today} · contains personal data, handle with care`,
          columns: [
            { header: "No." }, { header: "Full name", width: 28 }, { header: "Phone", width: 16 }, { header: "Gender" }, { header: "Date of birth" },
            { header: "Emergency contact", width: 24 }, { header: "Emergency phone", width: 16 }, { header: "Current plan", width: 24 },
            { header: "Latest end date" }, { header: "Joined" },
          ],
          rows,
        },
      ]),
    };
  }
}
