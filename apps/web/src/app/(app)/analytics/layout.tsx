import type { ReactNode } from "react";
import { getPublicSettings } from "@/lib/server-api";
import { AnalyticsShell } from "./shell";

export default async function AnalyticsLayout({ children }: { children: ReactNode }) {
  const settings = await getPublicSettings();
  return <AnalyticsShell businessName={settings.businessName}>{children}</AnalyticsShell>;
}
