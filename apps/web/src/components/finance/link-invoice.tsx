"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { readInvoiceText, type FiscalEntry, type FiscalLinkInput } from "@gym/shared";
import { useId, useState } from "react";
import { Button } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, type ApiError } from "@/lib/api";
import { money } from "@/lib/money";

export function LinkInvoiceForm({ id, formId, onLinked, onPending }: { id: string; formId: string; onLinked: (e: FiscalEntry) => void; onPending?: (busy: boolean) => void }) {
  const client = useQueryClient();
  const [scan, setScan] = useState("");
  const [number, setNumber] = useState("");
  const read = readInvoiceText(scan);
  const link = useMutation({
    mutationFn: (body: FiscalLinkInput) => api<FiscalEntry>(`/fiscal/${id}/link`, { method: "POST", body }),
    onMutate: () => onPending?.(true),
    onSettled: () => onPending?.(false),
    onSuccess: (entry) => {
      void client.invalidateQueries({ queryKey: ["fiscal"] });
      void client.invalidateQueries({ queryKey: ["sales"] });
      onLinked(entry);
    },
  });
  const change = (text: string) => {
    setScan(text);
    const found = readInvoiceText(text).invoiceNumber;
    if (found) setNumber(found);
  };
  const unread = !!scan.trim() && !read.qr && !read.irn && !read.invoiceNumber;

  return (
    <form
      id={formId}
      className="flex flex-col gap-3 text-left"
      onSubmit={(e) => {
        e.preventDefault();
        if (number.trim() && !unread) link.mutate({ invoiceNumber: number, irn: read.irn, qr: read.qr, total: read.total });
      }}
    >
      {link.error && <Alert tone="danger">{(link.error as ApiError).message}</Alert>}
      <Field label="SantimPay invoice number" required hint="Printed as Doc.No on the SantimPay receipt">
        {(p) => <Input {...p} value={number} onChange={(e) => setNumber(e.target.value)} className="font-mono" autoComplete="off" maxLength={40} />}
      </Field>
      <Field
        label="Scan the QR code (optional)"
        error={unread ? "That isn't a tax invoice QR code or a SantimPay receipt" : undefined}
        hint={
          read.qr || read.irn ? `Found: ${[read.qr && "tax authority link", read.irn && "IRN", read.total !== null && money(read.total)].filter(Boolean).join(", ")}` : "Or copy the whole SantimPay receipt page and paste it here"
        }
      >
        {(p) => (
          <Input
            {...p}
            value={scan}
            onChange={(e) => change(e.target.value)}
            onPaste={(e) => {
              e.preventDefault();
              change(e.clipboardData.getData("text"));
            }}
            onKeyDown={(e) => e.key === "Enter" && !number.trim() && e.preventDefault()}
            className="font-mono"
            autoComplete="off"
          />
        )}
      </Field>
    </form>
  );
}

export function LinkInvoiceDialog({ id, title, invoiceNumber, onClose }: { id: string; title: string; invoiceNumber: string | null; onClose: () => void }) {
  const client = useQueryClient();
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const unlink = useMutation({
    mutationFn: () => api<FiscalEntry>(`/fiscal/${id}/unlink`, { method: "POST" }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["fiscal"] });
      void client.invalidateQueries({ queryKey: ["sales"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={invoiceNumber ? `Now linked to SantimPay invoice ${invoiceNumber}. Enter the right one, or remove the link.` : "Make the invoice in SantimPay, then enter it here."}
      footer={
        <>
          {invoiceNumber && (
            <Button variant="ghost" onClick={() => unlink.mutate()} loading={unlink.isPending} className="mr-auto">
              Remove link
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            Link invoice
          </Button>
        </>
      }
    >
      {unlink.error && <Alert tone="danger">{(unlink.error as ApiError).message}</Alert>}
      <LinkInvoiceForm id={id} formId={formId} onLinked={onClose} onPending={setBusy} />
    </Dialog>
  );
}
