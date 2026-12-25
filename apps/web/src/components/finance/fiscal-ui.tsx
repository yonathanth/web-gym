import type { FiscalInfo, FiscalState } from "@gym/shared";
import { Badge, type BadgeTone } from "@/components/ui";

const STATES: Record<FiscalState, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting to send", tone: "warning" },
  sending: { label: "Sending", tone: "info" },
  issued: { label: "Issued", tone: "success" },
  failed: { label: "Refused", tone: "danger" },
  unconfirmed: { label: "Check needed", tone: "danger" },
};

export function FiscalBadge({ state, test }: { state: FiscalState; test: boolean }) {
  const s = STATES[state];
  return (
    <Badge tone={s.tone}>
      {s.label}
      {test && " · test"}
    </Badge>
  );
}

export const fiscalInProgress = (f: FiscalInfo | null | undefined) => f?.state === "pending" || f?.state === "sending" || !!f?.rrnPending;

export function FiscalLine({ label, fiscal }: { label: string; fiscal: FiscalInfo | null }) {
  if (!fiscal) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-hint">
      {label} <FiscalBadge state={fiscal.state} test={fiscal.test} />
      {fiscal.rrn && <span className="font-mono text-xs break-all">RRN {fiscal.rrn}</span>}
      {fiscal.rrnPending && <span className="text-xs text-warning">Waiting for the RRN</span>}
    </div>
  );
}
