"use client";

import { useQuery } from "@tanstack/react-query";
import { PAYMENT_METHODS, type Dashboard, type PaymentMethod } from "@gym/shared";
import { AlertTriangle, CalendarClock, Phone, ScanLine, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BarChart, HBarList } from "@/components/charts/bar-chart";
import { Alert, Badge, Card, CardHeader, EmptyState, Skeleton, StatCard } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { useCheckInEnabled } from "@/lib/app-settings";
import { timeAgo } from "@/lib/format";
import { compactBirr, money } from "@/lib/money";
import { useCan } from "@/lib/session";
import { DeskSection, MoreLink } from "./dashboard-desk";

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function change(now: number, before: number) {
  if (!before) return null;
  const pct = ((now - before) / Math.abs(before)) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%`;
}

const isOverdue = (since: string) => Date.now() - new Date(since).getTime() > 3_600_000;

export function DashboardView() {
  const can = useCan();
  const checkIn = useCheckInEnabled();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dashboard>("/analytics/dashboard"), refetchInterval: 60_000 });

  if (dash.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!dash.data) return <Alert tone="danger">{(dash.error as ApiError | null)?.message ?? "Could not load the dashboard."}</Alert>;
  const { money: m, members, stock, cash, fiscal, receivables, system } = dash.data;
  const analytics = can("analytics.view");
  const income = (x: { net: number; past: number }) => x.net + x.past;
  const withPast = (past: number) => (past ? ` · ${money(past)} past payments` : "");
  const pastInChart = m?.last14.some((d) => d.past);

  if (!m && !members && !stock && !cash && !receivables && !system && !can("sales.create")) {
    return <EmptyState title="Nothing to show yet" body="Your role doesn't include any dashboard figures. Use the menu to get to your work." />;
  }

  return (
    <div className="flex flex-col gap-6">
      {system && system.warnings.length > 0 && (
        <Alert tone="danger" title="Backups need attention">
          <ul className="list-disc pl-4">
            {system.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}
      {fiscal && fiscal.attention > 0 && (
        <Alert tone="danger" title={`${fiscal.attention} fiscal receipt${fiscal.attention === 1 ? " needs" : "s need"} attention`}>
          Check them in <Link href="/finance/fiscal" className="font-medium underline">Fiscal receipts</Link>.
        </Alert>
      )}
      {fiscal?.manual && fiscal.waiting > 0 && (
        <Alert tone="warning" title={`${fiscal.waiting} sale${fiscal.waiting === 1 ? " isn't" : "s or refunds aren't"} linked to an invoice`}>
          Link them in <Link href="/finance/fiscal" className="font-medium underline">Invoices</Link>.
        </Alert>
      )}
      {!fiscal?.manual && fiscal?.oldestWaitingAt && isOverdue(fiscal.oldestWaitingAt) && (
        <Alert tone="warning" title="Sales are waiting for their fiscal receipt">
          The oldest is from {timeAgo(fiscal.oldestWaitingAt)}. Check the internet connection, then <Link href="/finance/fiscal" className="font-medium underline">Fiscal receipts</Link>.
        </Alert>
      )}
      {cash && cash.unclosedPastDays > 0 && (
        <Alert tone="warning" title={`${cash.unclosedPastDays} past day${cash.unclosedPastDays === 1 ? " is" : "s are"} not closed`}>
          Close them in <Link href="/finance" className="font-medium underline">Finance</Link> so they are locked.
        </Alert>
      )}

      {receivables && receivables.overdueCount > 0 && (
        <Alert tone="warning" title={`${money(receivables.overdue)} is overdue`}>
          {receivables.overdueCount} credit sale{receivables.overdueCount === 1 ? "" : "s"} should have been paid by now. See <Link href="/finance/credit" className="font-medium underline">Owed to us</Link>.
        </Alert>
      )}

      {m && (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <StatCard
              label="Today"
              value={money(income(m.today))}
              hint={`${m.today.saleCount} sales${withPast(m.today.past)}${change(income(m.today), income(m.yesterday)) ? ` · ${change(income(m.today), income(m.yesterday))} vs yesterday` : ""}`}
              icon={<Wallet />}
            />
            <StatCard label="Yesterday" value={money(income(m.yesterday))} hint={`${m.yesterday.saleCount} sales${withPast(m.yesterday.past)}`} />
            <StatCard
              label="This month"
              value={money(income(m.monthToDate))}
              hint={`${change(income(m.monthToDate), income(m.lastMonthToDate)) ? `${change(income(m.monthToDate), income(m.lastMonthToDate))} vs same days last month` : `${m.monthToDate.saleCount} sales`}${withPast(m.monthToDate.past)}`}
            />
            <StatCard label="VAT today" value={money(m.today.tax)} />
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title={pastInChart ? "Income, last 14 days" : "Net sales, last 14 days"} description={pastInChart ? "Net sales plus imported past payments." : undefined} aside={analytics ? <MoreLink href="/analytics">Analytics</MoreLink> : undefined} />
              <BarChart
                label={`${pastInChart ? "Income" : "Net sales"} for each of the last 14 days`}
                height={200}
                data={m.last14.map((d) => ({ key: d.date, label: SHORT.format(new Date(`${d.date}T00:00:00Z`)), value: income(d) }))}
                format={money}
                formatAxis={compactBirr}
                renderTooltip={(d) => (
                  <>
                    <p className="text-hint">{WEEKDAY.format(new Date(`${d.key}T00:00:00Z`))}</p>
                    <p className="tabular font-semibold">{money(d.value)}</p>
                  </>
                )}
              />
            </Card>
            <Card>
              <CardHeader title="Taken today" description="By payment method, after refunds." />
              <HBarList
                format={money}
                empty="No sales yet today."
                rows={(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).filter((k) => m.byMethodToday[k]).map((k) => ({ key: k, label: PAYMENT_METHODS[k], value: m.byMethodToday[k] }))}
              />
            </Card>
          </div>
        </>
      )}

      <DeskSection />

      {receivables && receivables.count > 0 && (
        <Card>
          <CardHeader title="Owed to us" description={`${receivables.count} credit sale${receivables.count === 1 ? "" : "s"} not fully paid`} aside={<MoreLink href="/finance/credit">See who owes</MoreLink>} />
          <p className="tabular text-2xl font-bold tracking-tight">{money(receivables.total)}</p>
        </Card>
      )}

      {(members || stock || cash) && (
        <div className="grid gap-6 xl:grid-cols-3">
          {members && (
            <Card className={stock || cash ? "xl:col-span-2" : "xl:col-span-3"}>
              <CardHeader title="Members" aside={analytics ? <MoreLink href="/analytics/memberships">Membership report</MoreLink> : undefined} />
              <div className={checkIn ? "grid grid-cols-2 gap-4 sm:grid-cols-4" : "grid grid-cols-2 gap-4 sm:grid-cols-3"}>
                <Figure label="Active memberships" value={members.activeMemberships} />
                {checkIn && <Figure label="Check-ins today" value={members.checkInsToday} hint={members.deniedToday ? `${members.deniedToday} turned away` : undefined} icon={<ScanLine />} />}
                <Figure label="Expiring in 7 days" value={members.expiringWeek} hint="Not renewed yet" icon={<CalendarClock />} tone={members.expiringWeek ? "warning" : undefined} />
                <Figure label="Waiting for payment" value={members.pendingPayment} />
              </div>
              <div className="mt-5 border-t border-separator pt-4">
                <p className="mb-3 text-[15px] font-semibold">Renewals due this week</p>
                {!members.expiringSoon.length ? (
                  <p className="text-sm text-hint">No memberships end in the next 7 days.</p>
                ) : (
                  <ul className="grid gap-x-8 gap-y-3 text-sm md:grid-cols-2">
                    {members.expiringSoon.map((e) => (
                      <li key={e.id} className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <Link href={`/members/${e.owner.id}`} className="block truncate font-medium hover:underline">
                            {e.owner.fullName}
                          </Link>
                          <span className="flex items-center gap-1.5 truncate text-[13px] text-hint">
                            {e.planName}
                            {e.owner.phone && (
                              <>
                                {" · "}
                                <a href={`tel:${e.owner.phone}`} className="inline-flex items-center gap-1 hover:text-text">
                                  <Phone className="size-3" />
                                  {e.owner.phone}
                                </a>
                              </>
                            )}
                          </span>
                        </span>
                        <Badge tone={e.daysLeft <= 1 ? "danger" : "warning"}>{e.daysLeft === 0 ? "Ends today" : e.daysLeft === 1 ? "Ends tomorrow" : `${e.daysLeft} days left`}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
                {members.expiringWeek > members.expiringSoon.length && analytics && (
                  <div className="mt-3">
                    <MoreLink href="/analytics/memberships">{`All ${members.expiringWeek}`}</MoreLink>
                  </div>
                )}
              </div>
            </Card>
          )}
          {(stock || cash) && (
            <Card>
              {stock && (
                <>
                  <CardHeader title="Low stock" description={stock.lowCount ? `${stock.lowCount} item${stock.lowCount === 1 ? "" : "s"} at or below reorder level` : "Everything is above its reorder level."} />
                  {stock.items.length > 0 && (
                    <ul className="flex flex-col gap-2 text-sm">
                      {stock.items.map((i) => (
                        <li key={i.id} className="flex items-center justify-between gap-3">
                          <Link href={`/inventory/products/${i.id}`} className="min-w-0 truncate hover:underline">
                            {i.name}
                          </Link>
                          <span className={i.onHand === 0 ? "tabular shrink-0 font-semibold text-danger" : "tabular shrink-0 font-medium text-warning"}>
                            {i.onHand} left
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {stock.lowCount > stock.items.length && (
                    <div className="mt-3">
                      <MoreLink href="/inventory">All stock</MoreLink>
                    </div>
                  )}
                </>
              )}
              {cash && (
                <div className={stock ? "mt-5 border-t border-separator pt-4" : undefined}>
                  <p className="flex items-center gap-2 text-sm">
                    <Wallet className="size-4 text-hint" />
                    {cash.openDrawers ? `${cash.openDrawers} cash drawer${cash.openDrawers === 1 ? "" : "s"} open` : "No cash drawers open"}
                  </p>
                </div>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Figure({ label, value, hint, icon, tone }: { label: string; value: number; hint?: string; icon?: ReactNode; tone?: "warning" }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-sm text-hint [&_svg]:size-4">
        {icon}
        {label}
      </p>
      <p className={tone === "warning" ? "tabular mt-1 text-2xl font-bold tracking-tight text-warning" : "tabular mt-1 text-2xl font-bold tracking-tight"}>{value}</p>
      {hint && (
        <p className="mt-0.5 flex items-center gap-1 text-[13px] text-hint">
          {tone === "warning" && value > 0 && <AlertTriangle className="size-3" />}
          {hint}
        </p>
      )}
    </div>
  );
}
