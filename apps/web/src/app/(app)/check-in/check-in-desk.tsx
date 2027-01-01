"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AREAS, type Area, type CheckInEntry, type CheckInResult, type CheckInStats, type MemberSummary } from "@gym/shared";
import { AlertTriangle, CheckCircle2, ScanLine, XCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { MemberStatusBadge, useMemberSearch } from "../members/member-ui";
import { Badge, Card, CardHeader, PageHeader, Skeleton, StatCard } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";

const AREA_KEY = "gym.checkin.area";
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const areaListeners = new Set<() => void>();
const readArea = (): Area => (localStorage.getItem(AREA_KEY) === "spa" ? "spa" : "gym");
const subscribeArea = (cb: () => void) => {
  areaListeners.add(cb);
  return () => areaListeners.delete(cb);
};
const looksLikeScan = (v: string) => /^GYMM1:/i.test(v) || /^[A-Z2-9]{4}-?[A-Z2-9]{4}$/i.test(v) || /^(m-?)?\d{1,9}$/i.test(v);

function ResultCard({ result }: { result: CheckInResult }) {
  const Icon = result.allowed ? (result.warning ? AlertTriangle : CheckCircle2) : XCircle;
  return (
    <div
      role="status"
      aria-live="assertive"
      className={cn(
        "animate-[pop-in_0.2s_ease-out] rounded-3xl border-2 p-6",
        result.allowed ? (result.warning ? "border-warning-border bg-warning-soft" : "border-brand-border bg-brand-soft") : "border-danger-border bg-danger-soft",
      )}
    >
      <div className="flex items-start gap-4">
        <Icon className={cn("size-12 shrink-0", result.allowed ? (result.warning ? "text-warning" : "text-brand-ink") : "text-danger")} strokeWidth={2} />
        <div className="min-w-0">
          <p className={cn("text-3xl font-bold tracking-tight", result.allowed ? "text-text" : "text-danger")}>{result.allowed ? "Let in" : "Not allowed"}</p>
          <p className="mt-1 text-lg font-medium">{result.member?.fullName ?? result.pass?.productName ?? "Unknown"}</p>
          <p className="text-[15px] text-hint">{result.allowed ? (result.membership ? `${result.membership.planName} · until ${formatDate(result.membership.endDate)}` : result.pass ? `Pass ${result.pass.code}` : "") : result.message}</p>
          {result.warning && <p className="mt-2 font-semibold text-warning">{result.warning}</p>}
          {result.member && (
            <Link href={`/members/${result.member.id}`} className="mt-3 inline-block text-sm font-medium text-brand-ink hover:underline">
              Open {result.member.memberNumber}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export function CheckInDesk() {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const area = useSyncExternalStore(subscribeArea, readArea, () => "gym" as Area);
  const [value, setValue] = useState("");
  const [result, setResult] = useState<CheckInResult | null>(null);
  const search = useMemberSearch(looksLikeScan(value.trim()) ? "" : value);

  const stats = useQuery({ queryKey: ["check-ins", "stats"], queryFn: () => api<CheckInStats>("/check-ins/stats"), refetchInterval: 30_000 });
  const recent = useQuery({ queryKey: ["check-ins", "recent"], queryFn: () => api<CheckInEntry[]>("/check-ins?limit=15"), refetchInterval: 30_000 });

  const checkIn = useMutation({
    mutationFn: (body: { scan?: string; memberId?: string }) => api<CheckInResult>("/check-ins", { method: "POST", body: { area, ...body } }),
    onSuccess: (r) => {
      setResult(r);
      setValue("");
      void client.invalidateQueries({ queryKey: ["check-ins"] });
    },
    onSettled: () => input.current?.focus(),
  });

  const chooseArea = (a: Area) => {
    localStorage.setItem(AREA_KEY, a);
    areaListeners.forEach((cb) => cb());
    input.current?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!v) return;
    if (looksLikeScan(v)) checkIn.mutate({ scan: v });
    else if (search.data?.length === 1) checkIn.mutate({ memberId: search.data[0]!.id });
  };

  const pick = (m: MemberSummary) => checkIn.mutate({ memberId: m.id });
  const showResults = value.trim().length >= 2 && !looksLikeScan(value.trim());

  return (
    <>
      <PageHeader
        title="Check-in"
        subtitle="Scan a member card or day pass, or search by name."
        actions={
          <div className="flex rounded-xl border border-separator bg-surface p-1" role="radiogroup" aria-label="Area">
            {(Object.keys(AREAS) as Area[]).map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={area === a}
                onClick={() => chooseArea(a)}
                className={cn("rounded-lg px-5 py-2 text-sm font-semibold transition-colors", area === a ? "bg-ink text-white" : "text-hint hover:text-text")}
              >
                {AREAS[a]}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-5">
          <form onSubmit={submit} className="relative">
            <ScanLine className="pointer-events-none absolute top-1/2 left-4 size-6 -translate-y-1/2 text-hint" />
            <Input
              ref={input}
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={`Scan or search to check in to the ${AREAS[area].toLowerCase()}`}
              className="h-16 rounded-2xl pl-14 text-lg"
              aria-label="Scan or search"
              autoComplete="off"
            />
            {showResults && (
              <ul className="absolute inset-x-0 top-full z-20 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-separator bg-surface p-1.5 shadow-pop">
                {search.isLoading ? (
                  <li className="px-4 py-3 text-hint">Searching…</li>
                ) : !search.data?.length ? (
                  <li className="px-4 py-3 text-hint">No members found</li>
                ) : (
                  search.data.slice(0, 8).map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => pick(m)} className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left hover:bg-pill">
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-semibold">{m.fullName}</span>
                          <span className="block text-sm text-hint">
                            {m.memberNumber}
                            {m.currentPlan ? ` · ${m.currentPlan}` : ""}
                          </span>
                        </span>
                        <MemberStatusBadge status={m.status} membership={m.membership} />
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </form>

          {checkIn.error && <Alert tone="danger">{(checkIn.error as ApiError).message}</Alert>}
          {result ? (
            <ResultCard result={result} />
          ) : (
            <Card className="py-12 text-center">
              <p className="text-[15px] text-hint">Results appear here. USB scanners type into the box above.</p>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <StatCard label="In today" value={stats.data?.total ?? "—"} hint={stats.data ? `Gym ${stats.data.gym} · Spa ${stats.data.spa}` : undefined} />
            <StatCard label="Turned away" value={stats.data?.denied ?? "—"} />
          </div>
          <Card>
            <CardHeader title="Recent" />
            {recent.isLoading ? (
              <Skeleton className="h-48" />
            ) : !recent.data?.length ? (
              <p className="text-sm text-hint">No check-ins yet today.</p>
            ) : (
              <ul className="-mx-1 flex flex-col">
                {recent.data.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 rounded-lg px-1 py-2 text-sm">
                    <span className={cn("size-2 shrink-0 rounded-full", c.allowed ? "bg-brand" : "bg-danger")} aria-label={c.allowed ? "Allowed" : "Denied"} />
                    <span className="min-w-0 flex-1 truncate">
                      {c.member ? (
                        <Link href={`/members/${c.member.id}`} className="font-medium hover:underline">
                          {c.member.fullName}
                        </Link>
                      ) : (
                        <span className="font-medium">{c.pass ? `Pass ${c.pass.code}` : "Unknown"}</span>
                      )}
                    </span>
                    <Badge>{AREAS[c.area]}</Badge>
                    <span className="tabular text-xs text-hint">{timeOf(c.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
