"use client";

import { useQuery } from "@tanstack/react-query";
import { AREAS, type DrawerSummary, type MemberSummary, type PendingMembership, type PosCatalog } from "@gym/shared";
import { Dumbbell, Lock, Minus, Package, Plus, ScanLine, ShoppingCart, Sparkles, Trash2, Wallet, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { MemberPicker } from "../members/member-ui";
import { CloseDrawerDialog, OpenDrawerDialog, useMyDrawer } from "@/components/finance/finance-ui";
import { Badge, Button, Card, Chip, EmptyState, IconButton, PageHeader, Skeleton } from "@/components/ui";
import { Field, Input } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { money, parseBirr } from "@/lib/money";
import { useCan } from "@/lib/session";
import { priceLines, toSaleLines, type CartLine } from "./cart";
import { CheckoutDialog } from "./checkout-dialog";
import { MembershipTab } from "./membership-tab";

type Tab = "products" | "passes" | "memberships";

function Tile({ title, meta, price, disabled, onClick, icon }: { title: string; meta: string; price: number; disabled?: boolean; onClick: () => void; icon: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-28 flex-col justify-between rounded-2xl border border-separator bg-surface p-4 text-left shadow-card transition hover:border-brand-border hover:bg-brand-soft/30 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="line-clamp-2 text-[15px] font-semibold">{title}</span>
        <span className="text-hint [&_svg]:size-4">{icon}</span>
      </span>
      <span className="mt-2 flex items-end justify-between gap-2">
        <span className="text-xs text-hint">{meta}</span>
        <span className="tabular font-bold">{money(price)}</span>
      </span>
    </button>
  );
}

export function PosView() {
  const can = useCan();
  const drawer = useMyDrawer();
  const catalog = useQuery({ queryKey: ["pos", "catalog"], queryFn: () => api<PosCatalog>("/pos/catalog") });
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (searchParams.get("tab") === "memberships" ? "memberships" : "products"));
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<MemberSummary | null>(null);
  const [saleDiscount, setSaleDiscount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID());
  const [checkout, setCheckout] = useState(false);
  const [drawerDialog, setDrawerDialog] = useState<"open" | null>(null);
  const [closing, setClosing] = useState<DrawerSummary | null>(null);

  const mayDiscount = can("sales.discount");
  const priced = useMemo(() => priceLines(lines, parseBirr(saleDiscount) ?? 0), [lines, saleDiscount]);
  const hasDiscount = priced.discount > 0;
  const tooMuchDiscount = priced.lines.some((l) => l.discount > l.gross);
  const memberFromCart = lines.find((l) => l.kind === "membership")?.owner;

  const q = query.trim().toLowerCase();
  const products = (catalog.data?.products ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode === q);
  const passes = (catalog.data?.passes ?? []).filter((p) => !q || p.name.toLowerCase().includes(q));

  const update = (key: string, patch: Partial<CartLine>) => setLines((ls) => ls.map((l) => (l.key === key ? ({ ...l, ...patch } as CartLine) : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));

  const addProduct = (p: PosCatalog["products"][number]) => {
    const existing = lines.find((l) => l.kind === "product" && l.productId === p.id);
    if (existing) return update(existing.key, { quantity: existing.quantity + 1 });
    setLines((ls) => [
      ...ls,
      { key: crypto.randomUUID(), kind: "product", productId: p.id, name: p.name, unitPrice: p.price, taxRateBp: p.taxRateBp, priceIncludesTax: p.priceIncludesTax, quantity: 1, discount: "", max: p.trackStock ? p.onHand : null },
    ]);
  };
  const addPass = (p: PosCatalog["passes"][number]) =>
    setLines((ls) => [
      ...ls,
      { key: crypto.randomUUID(), kind: "day_pass", passProductId: p.id, name: p.name, unitPrice: p.price, taxRateBp: p.taxRateBp, priceIncludesTax: p.priceIncludesTax, quantity: 1, discount: "", holderName: "" },
    ]);
  const addMembership = (m: PendingMembership) => {
    if (lines.some((l) => l.kind === "membership" && l.membershipId === m.id)) return;
    setLines((ls) => [
      ...ls,
      { key: crypto.randomUUID(), kind: "membership", membershipId: m.id, name: `${m.planName} (${m.number})`, unitPrice: m.price, taxRateBp: m.taxRateBp, priceIncludesTax: m.priceIncludesTax, quantity: 1, discount: "", owner: m.owner },
    ]);
  };

  const scan = (e: FormEvent) => {
    e.preventDefault();
    const exact = catalog.data?.products.find((p) => p.barcode === query.trim() || p.sku.toLowerCase() === q);
    const target = exact ?? (products.length === 1 ? products[0] : undefined);
    if (target && (!target.trackStock || target.onHand > 0)) {
      addProduct(target);
      setQuery("");
    }
  };

  const reset = () => {
    setLines([]);
    setCustomer(null);
    setSaleDiscount("");
    setDiscountReason("");
    setClientRef(crypto.randomUUID());
    setCheckout(false);
  };

  const open = drawer.data?.drawer;
  const header = (
    <PageHeader
      title="Point of sale"
      actions={
        open ? (
          <div className="flex items-center gap-2">
            <Badge tone="brand" dot>
              {open.number} open since {formatDateTime(open.openedAt).split(", ").at(-1)}
            </Badge>
            {can("cash.operate") && (
              <Button variant="secondary" size="sm" onClick={() => setClosing(open)}>
                <Lock /> Close drawer
              </Button>
            )}
          </div>
        ) : undefined
      }
    />
  );

  if (drawer.isLoading || catalog.isLoading) {
    return (
      <>
        {header}
        <Skeleton className="h-96 rounded-2xl" />
      </>
    );
  }

  if (!open) {
    return (
      <>
        {header}
        <EmptyState
          icon={<Wallet />}
          title="Your cash drawer is closed"
          body={can("cash.operate") ? "Open it with the starting cash before you sell." : "Your role can't open a cash drawer. Ask a manager."}
          action={can("cash.operate") ? <Button onClick={() => setDrawerDialog("open")}>Open drawer</Button> : undefined}
        />
        {drawerDialog === "open" && <OpenDrawerDialog onClose={() => setDrawerDialog(null)} />}
        {closing && <CloseDrawerDialog drawer={closing} onClose={() => setClosing(null)} />}
      </>
    );
  }

  const sale = {
    clientRef,
    memberId: customer?.id ?? memberFromCart?.id ?? null,
    lines: toSaleLines(lines),
    discount: parseBirr(saleDiscount) ?? 0,
    discountReason: hasDiscount ? discountReason.trim() || null : null,
  };
  const canCharge = lines.length > 0 && !tooMuchDiscount && (!hasDiscount || discountReason.trim().length > 0);

  return (
    <>
      {header}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <form onSubmit={scan} className="relative min-w-64 flex-1">
              <ScanLine className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-hint" />
              <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Scan a barcode or search" className="h-12 pl-11" aria-label="Scan or search" />
            </form>
            <div className="flex gap-2">
              <Chip selected={tab === "products"} onClick={() => setTab("products")}>
                Products
              </Chip>
              <Chip selected={tab === "passes"} onClick={() => setTab("passes")}>
                Day passes
              </Chip>
              <Chip selected={tab === "memberships"} onClick={() => setTab("memberships")}>
                Memberships
              </Chip>
            </div>
          </div>

          {tab === "products" &&
            (products.length ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
                {products.map((p) => {
                  const inCart = lines.find((l) => l.kind === "product" && l.productId === p.id)?.quantity ?? 0;
                  const out = p.trackStock && p.onHand - inCart <= 0;
                  return <Tile key={p.id} title={p.name} meta={p.trackStock ? `${p.onHand - inCart} left` : (p.category ?? "")} price={p.price} disabled={out} onClick={() => addProduct(p)} icon={<Package />} />;
                })}
              </div>
            ) : (
              <EmptyState icon={<Package />} title={q ? "No products match" : "No products for sale"} />
            ))}

          {tab === "passes" &&
            (passes.length ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
                {passes.map((p) => (
                  <Tile
                    key={p.id}
                    title={p.name}
                    meta={`${AREAS[p.area]} · ${p.validityDays === 1 ? "today" : `${p.validityDays} days`}`}
                    price={p.price}
                    onClick={() => addPass(p)}
                    icon={p.area === "spa" ? <Sparkles /> : <Dumbbell />}
                  />
                ))}
              </div>
            ) : (
              <EmptyState icon={<Dumbbell />} title="No day passes for sale" />
            ))}

          {tab === "memberships" && <MembershipTab plans={catalog.data?.plans ?? []} inCart={lines.flatMap((l) => (l.kind === "membership" ? [l.membershipId] : []))} onAdd={addMembership} />}
        </div>

        <Card className="flex h-fit flex-col gap-4 xl:sticky xl:top-20">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <ShoppingCart className="size-5" /> Cart
            </h2>
            {lines.length > 0 && (
              <Button variant="ghost" size="sm" onClick={reset}>
                Clear
              </Button>
            )}
          </div>

          {customer ? (
            <div className="flex items-center justify-between rounded-xl bg-pill px-3 py-2 text-sm">
              <span>
                <span className="font-medium">{customer.fullName}</span> <span className="text-hint">{customer.memberNumber}</span>
              </span>
              <IconButton label="Remove customer" className="size-7" onClick={() => setCustomer(null)}>
                <X />
              </IconButton>
            </div>
          ) : memberFromCart ? (
            <p className="rounded-xl bg-pill px-3 py-2 text-sm">
              <span className="font-medium">{memberFromCart.fullName}</span> <span className="text-hint">{memberFromCart.memberNumber}</span>
            </p>
          ) : (
            <MemberPicker onPick={setCustomer} placeholder="Add a member (optional)" />
          )}

          {!lines.length ? (
            <p className="py-10 text-center text-sm text-hint">Tap an item to add it.</p>
          ) : (
            <ul className="-mx-1 flex max-h-[45vh] flex-col divide-y divide-separator overflow-y-auto">
              {lines.map((l, i) => {
                const p = priced.lines[i]!;
                const atMax = l.kind === "product" && l.max !== null && l.quantity >= l.max;
                return (
                  <li key={l.key} className="flex flex-col gap-2 px-1 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{l.name}</p>
                        <p className="text-xs text-hint">
                          {money(l.unitPrice)} each{l.kind === "membership" ? ` · ${l.owner.fullName}` : ""}
                        </p>
                      </div>
                      <p className="tabular shrink-0 font-semibold">{money(p.total)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {l.kind !== "membership" && (
                        <div className="flex items-center rounded-lg border border-separator">
                          <IconButton label="One less" className="size-8" onClick={() => (l.quantity > 1 ? update(l.key, { quantity: l.quantity - 1 }) : remove(l.key))}>
                            <Minus />
                          </IconButton>
                          <span className="tabular w-8 text-center text-sm font-semibold">{l.quantity}</span>
                          <IconButton label="One more" className="size-8" disabled={atMax} onClick={() => update(l.key, { quantity: l.quantity + 1 })}>
                            <Plus />
                          </IconButton>
                        </div>
                      )}
                      {l.kind === "day_pass" && (
                        <Input value={l.holderName} onChange={(e) => update(l.key, { holderName: e.target.value })} placeholder="Holder name" className="h-8 flex-1 text-sm" aria-label="Pass holder name" />
                      )}
                      {mayDiscount && (
                        <MoneyInput value={l.discount} onChange={(v) => update(l.key, { discount: v })} placeholder="Discount" className="h-8 w-32 text-sm" aria-label={`Discount on ${l.name}`} />
                      )}
                      <IconButton label={`Remove ${l.name}`} className="ml-auto size-8" onClick={() => remove(l.key)}>
                        <Trash2 />
                      </IconButton>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {mayDiscount && lines.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-separator pt-4">
              <Field label="Discount on the whole sale">{(p) => <MoneyInput {...p} value={saleDiscount} onChange={setSaleDiscount} />}</Field>
              {hasDiscount && <Field label="Reason for discount" required>{(p) => <Input {...p} value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="e.g. Staff price" />}</Field>}
            </div>
          )}

          <dl className="flex flex-col gap-1.5 border-t border-separator pt-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-hint">Subtotal</dt>
              <dd className="tabular">{money(priced.subtotal)}</dd>
            </div>
            {priced.discount > 0 && (
              <div className="flex justify-between">
                <dt className="text-hint">Discount</dt>
                <dd className={cn("tabular", tooMuchDiscount && "font-semibold text-danger")}>−{money(priced.discount)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-hint">VAT</dt>
              <dd className="tabular">{money(priced.tax)}</dd>
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <dt className="font-semibold">Total</dt>
              <dd className="tabular text-2xl font-bold tracking-tight">{money(priced.total)}</dd>
            </div>
          </dl>
          <Button variant="brand" size="lg" disabled={!canCharge} onClick={() => setCheckout(true)}>
            Charge {money(priced.total)}
          </Button>
        </Card>
      </div>

      {checkout && <CheckoutDialog total={priced.total} sale={sale} onClose={() => setCheckout(false)} onDone={reset} />}
      {closing && <CloseDrawerDialog drawer={closing} onClose={() => setClosing(null)} />}
    </>
  );
}
