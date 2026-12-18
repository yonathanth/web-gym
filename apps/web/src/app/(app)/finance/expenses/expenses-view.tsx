"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, businessToday, EXPENSE_CATEGORIES, PAYMENT_METHODS, type ExpenseCategory, type ExpenseEntry, type ExpenseInput, type PaymentMethod } from "@gym/shared";
import { Plus, Receipt, Undo2 } from "lucide-react";
import { useState } from "react";
import { METHODS, useMyDrawer } from "@/components/finance/finance-ui";
import { Badge, Button, EmptyState, IconButton, PageHeader, Skeleton, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { money, parseBirr } from "@/lib/money";
import { useCan } from "@/lib/session";

const CATEGORIES = Object.entries(EXPENSE_CATEGORIES) as [ExpenseCategory, string][];

function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const can = useCan();
  const hasDrawer = !!useMyDrawer(can("cash.operate")).data?.drawer;
  const client = useQueryClient();
  const [form, setForm] = useState({ date: businessToday(), category: "supplies" as ExpenseCategory, description: "", amount: "", method: "cash" as PaymentMethod, reference: "", payee: "", fromDrawer: false });
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: (body: ExpenseInput) => api<ExpenseEntry>("/expenses", { method: "POST", body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["expenses"] });
      void client.invalidateQueries({ queryKey: ["drawers"] });
      void client.invalidateQueries({ queryKey: ["finance"] });
      onClose();
    },
  });

  const submit = () => {
    const amount = parseBirr(form.amount);
    if (!amount) return setError("Enter the amount");
    if (form.description.trim().length < 2) return setError("Describe the expense");
    if (form.method !== "cash" && form.reference.trim().length < 4) return setError("Enter the transaction reference");
    setError(null);
    save.mutate({
      date: form.date,
      category: form.category,
      description: form.description.trim(),
      amount,
      method: form.method,
      reference: form.reference.trim() || null,
      payee: form.payee.trim() || null,
      fromDrawer: hasDrawer && form.method === "cash" && form.fromDrawer,
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Record an expense"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={save.isPending}>
            Save expense
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || save.error) && <Alert tone="danger">{error ?? (save.error as ApiError).message}</Alert>}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Date">{(p) => <Input {...p} type="date" max={businessToday()} value={form.date} onChange={(e) => set("date", e.target.value)} />}</Field>
          <Field label="Category">
            {(p) => (
              <Select {...p} value={form.category} onChange={(e) => set("category", e.target.value as ExpenseCategory)}>
                {CATEGORIES.map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label="What was it for">{(p) => <Textarea {...p} value={form.description} onChange={(e) => set("description", e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Amount">{(p) => <MoneyInput {...p} value={form.amount} onChange={(v) => set("amount", v)} />}</Field>
          <Field label="Paid to" hint="Optional">{(p) => <Input {...p} value={form.payee} onChange={(e) => set("payee", e.target.value)} />}</Field>
          <Field label="Paid with">
            {(p) => (
              <Select {...p} value={form.method} onChange={(e) => set("method", e.target.value as PaymentMethod)}>
                {METHODS.map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Reference">{(p) => <Input {...p} value={form.reference} onChange={(e) => set("reference", e.target.value)} disabled={form.method === "cash"} />}</Field>
        </div>
        {hasDrawer && form.method === "cash" && form.date === businessToday() && (
          <div className="-mx-3">
            <Checkbox label="Paid from my cash drawer" description="Takes the cash out of your open drawer." checked={form.fromDrawer} onChange={(v) => set("fromDrawer", v)} />
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function ExpensesView() {
  const can = useCan();
  const client = useQueryClient();
  const today = businessToday();
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<ExpenseEntry | null>(null);
  const [reason, setReason] = useState("");
  const expenses = useQuery({ queryKey: ["expenses", from, to], queryFn: () => api<ExpenseEntry[]>(`/expenses?from=${from}&to=${to}`) });
  const reverse = useMutation({
    mutationFn: (e: ExpenseEntry) => api<ExpenseEntry>(`/expenses/${e.id}/reverse`, { method: "POST", body: { reason: reason.trim() } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["expenses"] });
      void client.invalidateQueries({ queryKey: ["finance"] });
      setReversing(null);
      setReason("");
    },
  });
  const rows = expenses.data ?? [];
  const total = rows.reduce((a, e) => a + e.amount, 0);
  const manage = can("expenses.manage");

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle="Money spent running the gym. Mistakes are reversed, never deleted."
        actions={
          manage && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Record expense
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-44" />}</Field>
        <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-44" />}</Field>
        {rows.length > 0 && (
          <p className="pb-2.5 text-sm text-hint">
            Total <span className="tabular font-semibold text-text">{money(total)}</span>
          </p>
        )}
      </div>
      {expenses.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : !rows.length ? (
        <EmptyState icon={<Receipt />} title="No expenses in this period" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Number</Th>
              <Th>Date</Th>
              <Th>Category</Th>
              <Th>Description</Th>
              <Th>Paid with</Th>
              <Th className="text-right">Amount</Th>
              <Th />
            </tr>
          </THead>
          <TBody>
            {rows.map((e) => (
              <Tr key={e.id}>
                <Td className="font-mono text-sm">{e.number}</Td>
                <Td className="text-hint">{formatDate(e.date)}</Td>
                <Td>{EXPENSE_CATEGORIES[e.category]}</Td>
                <Td>
                  {e.description}
                  <p className="text-xs text-hint">
                    {[e.payee, e.by?.fullName, e.reason && `Reason: ${e.reason}`].filter(Boolean).join(" · ")}
                  </p>
                  {e.reversedBy && <Badge tone="danger">Reversed by {e.reversedBy.number}</Badge>}
                </Td>
                <Td className="text-hint">
                  {PAYMENT_METHODS[e.method]}
                  {e.fromDrawer && " (drawer)"}
                  {e.reference && <span className="block font-mono text-xs">{e.reference}</span>}
                </Td>
                <Td className={e.amount < 0 ? "tabular text-right font-medium text-danger" : "tabular text-right font-medium"}>{money(e.amount)}</Td>
                <Td className="text-right">
                  {manage && !e.reverses && !e.reversedBy && (
                    <IconButton label={`Reverse ${e.number}`} onClick={() => setReversing(e)}>
                      <Undo2 />
                    </IconButton>
                  )}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {adding && <ExpenseDialog onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={reversing !== null}
        onClose={() => {
          setReversing(null);
          setReason("");
          reverse.reset();
        }}
        onConfirm={() => {
          if (reversing && reason.trim().length >= 5) reverse.mutate(reversing);
        }}
        title={`Reverse ${reversing?.number ?? ""}?`}
        description="Adds a negative entry today that cancels this expense."
        confirmLabel="Reverse"
        tone="danger"
        loading={reverse.isPending}
        disabled={reason.trim().length < 5}
        error={reverse.error ? (reverse.error as ApiError).message : null}
      >
        <Field label="Reason" hint="At least 5 characters">
          {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </ConfirmDialog>
    </>
  );
}
