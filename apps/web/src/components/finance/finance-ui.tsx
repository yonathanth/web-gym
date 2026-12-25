"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_WITHHOLDING_BP, PAYMENT_METHODS, type ApprovalInput, type DrawerSummary, type PaymentInput, type PaymentMethod, type SaleSummary } from "@gym/shared";
import { Plus, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { birrInput, money, parseBirr } from "@/lib/money";

export const METHODS = Object.entries(PAYMENT_METHODS) as [PaymentMethod, string][];

const SALE_STATUS: Record<SaleSummary["status"], { label: string; tone: BadgeTone }> = {
  completed: { label: "Paid", tone: "success" },
  partially_refunded: { label: "Part refunded", tone: "warning" },
  refunded: { label: "Refunded", tone: "neutral" },
  voided: { label: "Voided", tone: "danger" },
};

export function SaleStatusBadge({ sale }: { sale: Pick<SaleSummary, "status" | "balance"> }) {
  const { status, balance } = sale;
  if (balance.outstanding > 0) return <Badge tone="warning">{balance.received + balance.withheld > 0 ? "Part paid" : "Not paid"}</Badge>;
  return <Badge tone={SALE_STATUS[status].tone}>{SALE_STATUS[status].label}</Badge>;
}

export type PaymentRow = { method: PaymentMethod; amount: string; reference: string };

export function toPayments(rows: PaymentRow[]): PaymentInput[] | null {
  const out: PaymentInput[] = [];
  for (const r of rows) {
    const amount = parseBirr(r.amount);
    if (amount === null) return null;
    if (amount > 0) out.push({ method: r.method, amount, reference: r.reference.trim() || null });
  }
  return out;
}

export function rowsTotal(rows: PaymentRow[]) {
  return rows.reduce((a, r) => a + (parseBirr(r.amount) ?? 0), 0);
}

export function PaymentEditor({ rows, onChange, total, label = "Paid with" }: { rows: PaymentRow[]; onChange: (rows: PaymentRow[]) => void; total: number; label?: string }) {
  const remaining = total - rowsTotal(rows);
  const set = (i: number, patch: Partial<PaymentRow>) => onChange(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{label}</p>
        <p className={remaining === 0 ? "text-sm text-hint" : "text-sm font-semibold text-warning"}>
          {remaining === 0 ? "Fully covered" : remaining > 0 ? `${money(remaining)} still to cover` : `${money(-remaining)} too much`}
        </p>
      </div>
      {rows.map((r, i) => (
        <div key={i} className={cn("grid grid-cols-[150px_minmax(0,1fr)_auto] items-center gap-2", i > 0 && "border-t border-separator-subtle pt-2")}>
          <Select aria-label="Method" value={r.method} onChange={(e) => set(i, { method: e.target.value as PaymentMethod, ...(e.target.value === "cash" ? { reference: "" } : {}) })}>
            {METHODS.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <MoneyInput aria-label="Amount" value={r.amount} onChange={(v) => set(i, { amount: v })} />
          <IconButton label="Remove payment" onClick={() => onChange(rows.filter((_, j) => j !== i))} disabled={rows.length === 1}>
            <X />
          </IconButton>
          {r.method !== "cash" && (
            <Input aria-label="Reference" value={r.reference} onChange={(e) => set(i, { reference: e.target.value })} placeholder="Reference (optional)" autoComplete="off" maxLength={60} className="col-span-2" />
          )}
        </div>
      ))}
      {rows.length < 5 && (
        <button
          type="button"
          className="inline-flex w-fit items-center gap-1 text-sm font-medium text-brand-ink hover:underline"
          onClick={() => onChange([...rows, { method: "telebirr", amount: remaining > 0 ? birrInput(remaining) : "", reference: "" }])}
        >
          <Plus className="size-4" /> Split payment
        </button>
      )}
    </div>
  );
}

export type WithholdingState = { on: boolean; rate: string };
export const NO_WITHHOLDING: WithholdingState = { on: false, rate: String(DEFAULT_WITHHOLDING_BP / 100) };

/** Basis points, or null when off or not a valid rate. */
export function withholdingRate(v: WithholdingState): number | null {
  if (!v.on || !/^\d{1,2}(\.\d{1,2})?$/.test(v.rate)) return null;
  const bp = Math.round(Number(v.rate) * 100);
  return bp > 0 && bp <= 5_000 ? bp : null;
}

export function WithholdingFields({ value, onChange, amount }: { value: WithholdingState; onChange: (v: WithholdingState) => void; amount: number }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-separator p-3">
      <Toggle checked={value.on} onChange={(on) => onChange({ ...value, on })} label="Company withholds tax" description="They keep part of the price and pay it to the tax office for you." />
      {value.on && (
        <div className="flex items-end justify-between gap-4">
          <div className="w-28">
            <Field label="Rate %">{(p) => <Input {...p} inputMode="decimal" value={value.rate} onChange={(e) => onChange({ ...value, rate: e.target.value.replace(/[^\d.]/g, "") })} className="tabular" />}</Field>
          </div>
          <p className="pb-2.5 text-sm text-hint">
            Withheld <span className="tabular font-semibold text-text">{money(amount)}</span>
          </p>
        </div>
      )}
    </div>
  );
}

export function ApprovalFields({ value, onChange }: { value: ApprovalInput; onChange: (v: ApprovalInput) => void }) {
  return (
    <div className="rounded-xl border border-warning-border bg-warning-soft/40 p-4">
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4" /> A manager needs to approve this
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Approver email">{(p) => <Input {...p} type="email" autoComplete="off" value={value.email} onChange={(e) => onChange({ ...value, email: e.target.value })} />}</Field>
        <Field label="Approver password">{(p) => <Input {...p} type="password" autoComplete="off" value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} />}</Field>
        <Field label="Authenticator code" hint="Only if they use two-step sign-in">
          {(p) => <Input {...p} inputMode="numeric" autoComplete="off" maxLength={6} value={value.code ?? ""} onChange={(e) => onChange({ ...value, code: e.target.value.replace(/\D/g, "") })} />}
        </Field>
      </div>
    </div>
  );
}

export const needsApproval = (error: unknown) => {
  const code = (error as ApiError | null)?.code;
  return code === "approval_required" || code === "approval_invalid" || code === "approval_code_required";
};

export function useMyDrawer(enabled = true) {
  return useQuery({ queryKey: ["drawers", "mine"], queryFn: () => api<{ drawer: DrawerSummary | null }>("/drawers/mine"), enabled });
}

export function OpenDrawerDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [float, setFloat] = useState("");
  const open = useMutation({
    mutationFn: (openingFloat: number) => api<DrawerSummary>("/drawers/open", { method: "POST", body: { openingFloat } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["drawers"] });
      onClose();
    },
  });
  const amount = parseBirr(float || "0");
  return (
    <Dialog
      open
      onClose={onClose}
      title="Open cash drawer"
      description="Count the cash in the drawer before your first sale."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => amount !== null && open.mutate(amount)} loading={open.isPending} disabled={amount === null}>
            Open drawer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {open.error && <Alert tone="danger">{(open.error as ApiError).message}</Alert>}
        <Field label="Starting cash (float)">{(p) => <MoneyInput {...p} autoFocus value={float} onChange={setFloat} />}</Field>
      </div>
    </Dialog>
  );
}

export function CloseDrawerDialog({ drawer, onClose, force }: { drawer: DrawerSummary; onClose: () => void; force?: boolean }) {
  const client = useQueryClient();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const close = useMutation({
    mutationFn: (body: { counted: number; note: string | null }) => api<DrawerSummary>(`/drawers/${drawer.id}/${force ? "force-close" : "close"}`, { method: "POST", body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["drawers"] });
      void client.invalidateQueries({ queryKey: ["finance"] });
    },
  });
  const amount = parseBirr(counted);
  const result = close.data;

  if (result) {
    const v = result.variance ?? 0;
    return (
      <Dialog open onClose={onClose} title={`${result.number} closed`} footer={
          <>
            <ButtonLink href={`/drawer-report/${result.id}`} target="_blank" variant="secondary">
              Z report
            </ButtonLink>
            <Button onClick={onClose}>Done</Button>
          </>
        }>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <dt className="text-hint">Expected</dt>
          <dd className="tabular text-right font-medium">{money(result.expected ?? 0)}</dd>
          <dt className="text-hint">Counted</dt>
          <dd className="tabular text-right font-medium">{money(result.counted ?? 0)}</dd>
          <dt className="font-semibold">{v === 0 ? "Balanced" : v > 0 ? "Over" : "Short"}</dt>
          <dd className={v === 0 ? "tabular text-right font-bold text-brand-ink" : "tabular text-right font-bold text-danger"}>{money(v)}</dd>
        </dl>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={force ? `Force close ${drawer.number}` : "Close cash drawer"}
      description={force ? `${drawer.user.fullName}'s drawer. Count the cash and say why you're closing it.` : "Count every note and coin in the drawer, then enter the total."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => amount !== null && close.mutate({ counted: amount, note: note.trim() || null })} loading={close.isPending} disabled={amount === null || (force && note.trim().length < 5)}>
            Close drawer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {close.error && <Alert tone="danger">{(close.error as ApiError).message}</Alert>}
        <Field label="Cash counted">{(p) => <MoneyInput {...p} autoFocus value={counted} onChange={setCounted} />}</Field>
        <Field label={force ? "Reason" : "Note"} hint={force ? undefined : "Optional"}>
          {(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}
