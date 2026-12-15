import type { ReactNode } from "react";
import { SessionGate } from "@/components/auth/session-gate";
import { AppShell } from "@/components/shell/app-shell";
import { getPublicSettings } from "@/lib/server-api";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { businessName } = await getPublicSettings();
  return (
    <SessionGate businessName={businessName}>
      <AppShell businessName={businessName}>{children}</AppShell>
    </SessionGate>
  );
}
