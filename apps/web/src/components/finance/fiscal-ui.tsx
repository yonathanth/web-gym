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

export const fiscalInProgress = (f: FiscalInfo | null | undefined) => f?.state === "pending" || f?.state === "sending";
