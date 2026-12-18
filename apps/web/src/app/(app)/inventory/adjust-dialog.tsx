"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ADJUSTMENT_REASONS, adjustmentSchema, type AdjustmentReason, type MovementEntry, type ProductSummary } from "@gym/shared";
import { useState } from "react";
import { Chip } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { birrInput, money, parseBirr } from "@/lib/money";

const reasonsFor = (direction: "in" | "out") =>
  (Object.entries(ADJUSTMENT_REASONS) as [AdjustmentReason, (typeof ADJUSTMENT_REASONS)[AdjustmentReason]][]).filter(([, r]) => r.direction === "both" || r.direction === direction);

export function AdjustDialog({ product, open, onClose }: { product: ProductSummary; open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [direction, setDirection] = useState<"in" | "out">("out");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState<AdjustmentReason>("damaged");
  const [note, setNote] = useState("");
  const [unitCost, setUnitCost] = useState(birrInput(product.avgCost));
  const [error, setError] = useState<string | null>(null);

  const adjust = useMutation({
    mutationFn: (body: unknown) => api<MovementEntry>("/inventory/adjustments", { method: "POST", body }),
    onSuccess: (m) => {
      void client.invalidateQueries({ queryKey: ["catalog"] });
      void client.invalidateQueries({ queryKey: ["inventory"] });
      void client.invalidateQueries({ queryKey: ["audit"] });
      toast(`Stock ${m.quantity > 0 ? "added" : "removed"}: ${Math.abs(m.quantity)} ${product.unit}`);
      setQuantity("1");
      setNote("");
      onClose();
    },
  });

  const switchDirection = (d: "in" | "out") => {
    setDirection(d);
    setReason(d === "out" ? "damaged" : "found");
  };

  const qty = Number(quantity);
  const after = product.onHand + (direction === "in" ? qty : -qty);

  const submit = () => {
    const cost = direction === "in" ? parseBirr(unitCost) : undefined;
    if (direction === "in" && cost === null) return setError("Enter the unit cost");
    const parsed = adjustmentSchema.safeParse({ productId: product.id, direction, quantity: qty, reason, note, unitCost: cost ?? undefined });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the form");
    setError(null);
    adjust.mutate(parsed.data);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Adjust ${product.name}`}
      description={`${product.onHand} ${product.unit} in stock now. The change is recorded with your name.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={direction === "out" ? "danger" : "primary"} onClick={submit} loading={adjust.isPending}>
            {direction === "out" ? "Remove stock" : "Add stock"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || adjust.error) && <Alert tone="danger">{error ?? (adjust.error as ApiError).message}</Alert>}
        <div className="flex gap-2">
          <Chip selected={direction === "out"} onClick={() => switchDirection("out")}>
            Remove
          </Chip>
          <Chip selected={direction === "in"} onClick={() => switchDirection("in")}>
            Add
          </Chip>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={`Quantity (${product.unit})`}>
            {(p) => <Input {...p} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} className="tabular" />}
          </Field>
          <Field label="Reason">
            {(p) => (
              <Select {...p} value={reason} onChange={(e) => setReason(e.target.value as AdjustmentReason)}>
                {reasonsFor(direction).map(([key, r]) => (
                  <option key={key} value={key}>
                    {r.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {direction === "in" && (
          <Field label="Unit cost" hint={`Current average ${money(product.avgCost ?? 0)}`}>
            {(p) => <MoneyInput {...p} value={unitCost} onChange={setUnitCost} />}
          </Field>
        )}
        <Field label={reason === "other" ? "Note (required)" : "Note"}>{(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened?" />}</Field>
        {qty > 0 && (
          <p className={after < 0 ? "text-sm text-danger" : "text-sm text-hint"}>
            {after < 0 ? `Only ${product.onHand} ${product.unit} in stock.` : `Stock after: ${after} ${product.unit}`}
          </p>
        )}
      </div>
    </Dialog>
  );
}
