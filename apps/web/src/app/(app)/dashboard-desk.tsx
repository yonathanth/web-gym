"use client";

import { useQuery } from "@tanstack/react-query";
import { businessToday, PAYMENT_METHODS, type PendingMembership, type SalePage } from "@gym/shared";
import { ArrowRight, CreditCard, Receipt, ScanLine, ShoppingCart, UserPlus, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SaleStatusBadge, useMyDrawer } from "@/components/finance/finance-ui";
import { Card, CardHeader, Skeleton, StatCard } from "@/components/ui";
import { api } from "@/lib/api";
import { useCheckInEnabled } from "@/lib/app-settings";
import { money } from "@/lib/money";
import { useCan, useMe } from "@/lib/session";

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Addis_Ababa" });

export function MoreLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-brand-ink hover:underline">
      {children} <ArrowRight className="size-3.5" />
    </Link>
  );
}

function Action({ href, icon, label, hint }: { href: string; icon: ReactNode; label: string; hint: string }) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-xl border border-separator px-3.5 py-3 transition-colors hover:border-brand-border hover:bg-brand-soft"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink [&_svg]:size-[18px]">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold">{label}</span>
        <span className="block truncate text-[13px] text-hint">{hint}</span>
      </span>
    </Link>
  );
}

export function DeskSection() {
  const can = useCan();
  const me = useMe();
  const checkIn = useCheckInEnabled();
  const today = businessToday();
  const sells = can("sales.create");
  const drawer = useMyDrawer(can("cash.operate"));
  const mine = useQuery({
    queryKey: ["sales", "list", { cashierId: me.id, from: today, to: today }],
    queryFn: () => api<SalePage>(`/sales?from=${today}&to=${today}&cashierId=${me.id}&limit=100`),
    enabled: sells && can("sales.view"),
    refetchInterval: 60_000,
  });
  const pending = useQuery({ queryKey: ["pos", "pending", "dashboard"], queryFn: () => api<PendingMembership[]>("/pos/pending-memberships"), enabled: sells, refetchInterval: 60_000 });

  if (!sells) return null;
  const sales = mine.data?.entries ?? [];
  const kept = sales.filter((s) => s.status !== "voided");
  const net = kept.reduce((sum, s) => sum + s.balance.charged, 0);
  const open = drawer.data?.drawer;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {can("cash.operate") && (
          <StatCard
            label="Your drawer"
            value={drawer.isLoading ? "…" : open ? "Open" : "Closed"}
            hint={open ? `Since ${TIME.format(new Date(open.openedAt))} · float ${money(open.openingFloat)}` : "Open it before your first sale."}
            icon={<Wallet />}
          />
        )}
        {can("sales.view") && <StatCard label="Your sales today" value={mine.isLoading ? "…" : money(net)} hint={`${kept.length} sale${kept.length === 1 ? "" : "s"}, after refunds`} icon={<Receipt />} />}
        <Card className={can("cash.operate") && can("sales.view") ? "sm:col-span-2" : "sm:col-span-2 xl:col-span-3"}>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Action href="/pos" icon={<ShoppingCart />} label="New sale" hint="Products, passes and memberships" />
            {can("members.manage") && <Action href="/members?new=1" icon={<UserPlus />} label="Add member" hint="Register someone new" />}
            <Action href="/pos?tab=memberships" icon={<CreditCard />} label="Take membership payment" hint="Activate a waiting membership" />
            {checkIn && can("checkin.operate") && <Action href="/check-in" icon={<ScanLine />} label="Check in" hint="Scan a card or pass" />}
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {can("sales.view") && (
          <Card className="xl:col-span-2">
            <CardHeader title="Your recent sales" aside={sales.length > 0 ? <MoreLink href="/sales">All your sales</MoreLink> : undefined} />
            {mine.isLoading ? (
              <Skeleton className="h-40 rounded-xl" />
            ) : !sales.length ? (
              <p className="py-6 text-center text-sm text-hint">No sales from you yet today.</p>
            ) : (
              <ul className="-mx-2 flex flex-col">
                {sales.slice(0, 6).map((s) => (
                  <li key={s.id}>
                    <Link href={`/sales/${s.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm hover:bg-pill">
                      <span className="w-14 shrink-0 font-mono font-medium">{s.number}</span>
                      <span className="tabular w-12 shrink-0 text-hint">{TIME.format(new Date(s.at))}</span>
                      <span className="min-w-0 flex-1 truncate">{s.customer?.fullName ?? <span className="text-hint">Walk-in</span>}</span>
                      <span className="hidden shrink-0 text-hint md:inline">{s.methods.map((m) => PAYMENT_METHODS[m]).join(", ")}</span>
                      <span className="tabular w-28 shrink-0 text-right font-semibold">{money(s.total)}</span>
                      <span className="hidden w-24 shrink-0 justify-end sm:flex">{(s.status !== "completed" || s.balance.outstanding > 0) && <SaleStatusBadge sale={s} />}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        <Card className={can("sales.view") ? undefined : "xl:col-span-3"}>
          <CardHeader
            title="Waiting for payment"
            description="Memberships that start once they're paid."
            aside={pending.data && pending.data.length > 0 ? <MoreLink href="/pos?tab=memberships">Take payment</MoreLink> : undefined}
          />
          {pending.isLoading ? (
            <Skeleton className="h-40 rounded-xl" />
          ) : !pending.data?.length ? (
            <p className="py-6 text-center text-sm text-hint">Nobody is waiting to pay.</p>
          ) : (
            <ul className="flex flex-col gap-3 text-sm">
              {pending.data.slice(0, 5).map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <Link href={`/members/${p.owner.id}`} className="block truncate font-medium hover:underline">
                      {p.owner.fullName}
                    </Link>
                    <span className="block truncate text-[13px] text-hint">{p.planName}</span>
                  </span>
                  <span className="tabular shrink-0 font-semibold">{money(p.price)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
