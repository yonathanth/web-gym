"use client";

import { useQuery } from "@tanstack/react-query";
import { MEMBER_STANDINGS, MEMBERSHIP_STATUS_LABELS, type MembershipStatus, type MemberSummary } from "@gym/shared";
import { Search } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

const STATUS_TONES: Record<MembershipStatus, BadgeTone> = {
  active: "success",
  frozen: "info",
  scheduled: "brand",
  pending_payment: "warning",
  expired: "neutral",
  cancelled: "danger",
};

export function MembershipStatusBadge({ status }: { status: MembershipStatus }) {
  return (
    <Badge tone={STATUS_TONES[status]} dot={status === "active" || status === "frozen"}>
      {MEMBERSHIP_STATUS_LABELS[status]}
    </Badge>
  );
}

export function MemberStatusBadge({ status, membership }: Pick<MemberSummary, "status" | "membership">) {
  if (status === "archived") return <Badge>Archived</Badge>;
  if (membership === "none") return <Badge>{MEMBER_STANDINGS.none}</Badge>;
  return <MembershipStatusBadge status={membership} />;
}

export function useMemberSearch(query: string, enabled = true) {
  const deferred = useDeferredValue(query.trim());
  return useQuery({
    queryKey: ["members", "search", deferred],
    queryFn: () => api<MemberSummary[]>(`/members?search=${encodeURIComponent(deferred)}`),
    enabled: enabled && deferred.length >= 2,
    staleTime: 10_000,
  });
}

export function MemberPicker({ onPick, exclude = [], placeholder = "Search name, phone or member number" }: { onPick: (m: MemberSummary) => void; exclude?: string[]; placeholder?: string }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const results = useMemberSearch(query, open);
  const matches = (results.data ?? []).filter((m) => !exclude.includes(m.id)).slice(0, 8);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-hint" />
      <Input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        className="pl-10"
        role="combobox"
        aria-expanded={open}
      />
      {open && query.trim().length >= 2 && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-separator bg-surface p-1 shadow-pop">
          {results.isLoading ? (
            <li className="px-3 py-2 text-sm text-hint">Searching…</li>
          ) : !matches.length ? (
            <li className="px-3 py-2 text-sm text-hint">No members found</li>
          ) : (
            matches.map((m) => (
              <li
                key={m.id}
                role="option"
                aria-selected={false}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onPick(m);
                  setQuery("");
                  setOpen(false);
                }}
                className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-pill")}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{m.fullName}</span>
                  <span className="block text-xs text-hint">
                    {m.memberNumber}
                    {m.phone ? ` · ${m.phone}` : ""}
                  </span>
                </span>
                <MemberStatusBadge status={m.status} membership={m.membership} />
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
