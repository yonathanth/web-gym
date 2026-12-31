"use client";

import type { FiscalInfo, FiscalState } from "@gym/shared";
import { ExternalLink, Link2 } from "lucide-react";
import { useState } from "react";
import { Badge, Button, type BadgeTone } from "@/components/ui";
import { useCan } from "@/lib/session";
import { LinkInvoiceDialog } from "./link-invoice";

const STATES: Record<FiscalState, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting to send", tone: "warning" },
  sending: { label: "Sending", tone: "info" },
  issued: { label: "Issued", tone: "success" },
  failed: { label: "Refused", tone: "danger" },
  unconfirmed: { label: "Check needed", tone: "danger" },
};

export function FiscalBadge({ state, test, manual }: { state: FiscalState; test: boolean; manual: boolean }) {
  const s = STATES[state];
  return (
    <Badge tone={s.tone}>
      {manual ? (state === "issued" ? "Linked" : "Not linked") : s.label}
      {test && " · test"}
    </Badge>
  );
}

export const fiscalInProgress = (f: FiscalInfo | null | undefined) => !!f && !f.manual && (f.state === "pending" || f.state === "sending" || f.rrnPending);

type Linkable = Pick<FiscalInfo, "id" | "manual" | "state" | "invoiceNumber" | "verifyUrl">;

export function InvoiceLink({ fiscal, title }: { fiscal: Linkable; title: string }) {
  const can = useCan();
  const [open, setOpen] = useState(false);
  if (!fiscal.manual) return null;
  const linked = fiscal.state === "issued";
  const allowed = linked ? can("fiscal.manage") : can(["fiscal.manage", "sales.create"], "any");
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {linked && <span className="font-mono text-sm">No. {fiscal.invoiceNumber}</span>}
      {fiscal.verifyUrl && (
        <a href={fiscal.verifyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm underline">
          Open official invoice <ExternalLink className="size-3.5" />
        </a>
      )}
      {allowed && (
        <Button size="sm" variant={linked ? "ghost" : "secondary"} onClick={() => setOpen(true)}>
          {!linked && <Link2 />} {linked ? "Change" : "Link SantimPay invoice"}
        </Button>
      )}
      {open && <LinkInvoiceDialog id={fiscal.id} title={title} invoiceNumber={fiscal.invoiceNumber} onClose={() => setOpen(false)} />}
    </span>
  );
}

export function FiscalLine({ label, fiscal }: { label: string; fiscal: FiscalInfo | null }) {
  if (!fiscal) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-hint">
      {label} <FiscalBadge state={fiscal.state} test={fiscal.test} manual={fiscal.manual} />
      <InvoiceLink fiscal={fiscal} title={`Link the ${label.toLowerCase()}`} />
      {fiscal.rrn && <span className="font-mono text-xs break-all">RRN {fiscal.rrn}</span>}
      {fiscal.rrnPending && <span className="text-xs text-warning">Waiting for the RRN</span>}
    </div>
  );
}
