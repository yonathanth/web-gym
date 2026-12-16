"use client";

import { Dumbbell, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAppSettings } from "@/lib/app-settings";
import { cn } from "@/lib/cn";
import { IconButton } from "../ui/button";
import { useMe } from "@/lib/session";
import { isActive, visibleNav } from "./nav";
import { UserMenu } from "./user-menu";

function Brand({ name }: { name: string }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-2">
      <span className="grid size-9 place-items-center rounded-xl bg-brand text-brand-text">
        <Dumbbell className="size-[18px]" strokeWidth={2.25} />
      </span>
      <span className="truncate text-[17px] font-bold tracking-tight">{name}</span>
    </Link>
  );
}

function Sidebar({ businessName, onNavigate }: { businessName: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const me = useMe();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-3">
        <Brand name={businessName} />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-6">
        {visibleNav(me.permissions).map((group) => (
          <div key={group.label} className="mt-5 first:mt-2">
            <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-hint-light uppercase">{group.label}</p>
            <ul className="flex flex-col gap-0.5">
              {group.items.map(({ href, label, icon: Icon, ready }) => {
                const active = isActive(pathname, href);
                const body = (
                  <>
                    <Icon className={cn("size-[18px] shrink-0", active ? "text-brand-ink" : "text-hint")} strokeWidth={active ? 2.25 : 2} />
                    <span className="flex-1 truncate">{label}</span>
                    {!ready && <span className="rounded-full bg-pill px-2 py-0.5 text-[10px] font-semibold text-hint-light">Soon</span>}
                  </>
                );
                const base = "relative flex h-10 items-center gap-3 rounded-xl px-3 text-[14px] font-medium transition-colors";
                return (
                  <li key={href}>
                    {ready ? (
                      <Link
                        href={href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          base,
                          active
                            ? "bg-brand-soft text-text before:absolute before:top-2 before:bottom-2 before:-left-3 before:w-1 before:rounded-r-full before:bg-brand"
                            : "text-hint hover:bg-pill hover:text-text",
                        )}
                      >
                        {body}
                      </Link>
                    ) : (
                      <span aria-disabled className={cn(base, "cursor-not-allowed text-hint-light")}>
                        {body}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}

export function AppShell({ businessName, children }: { businessName: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useAppSettings();

  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[var(--sidebar-width)] border-r border-separator bg-surface lg:block print:hidden">
        <Sidebar businessName={businessName} />
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div aria-hidden onClick={() => setOpen(false)} className="absolute inset-0 animate-[fade-in_0.2s_ease-out] bg-black/40" />
          <aside className="relative h-full w-[min(var(--sidebar-width),85vw)] animate-[drawer-in_0.22s_ease-out] bg-surface shadow-pop">
            <IconButton label="Close menu" onClick={() => setOpen(false)} className="absolute top-3.5 right-3">
              <X />
            </IconButton>
            <Sidebar businessName={businessName} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-[var(--sidebar-width)]">
        <header className="sticky top-0 z-20 flex h-16 print:hidden items-center gap-3 border-b border-separator bg-bg/85 px-4 backdrop-blur lg:px-8">
          <IconButton label="Open menu" onClick={() => setOpen(true)} className="lg:hidden">
            <Menu />
          </IconButton>
          <div className="lg:hidden">
            <Brand name={businessName} />
          </div>
          <div className="ml-auto">
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl animate-fade-up px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
