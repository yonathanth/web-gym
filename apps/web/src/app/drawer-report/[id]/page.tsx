import type { Metadata } from "next";
import { getPublicSettings } from "@/lib/server-api";
import { DrawerReportView } from "./drawer-report-view";

export const metadata: Metadata = { title: "Drawer report" };

export default async function DrawerReportPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { businessName }] = await Promise.all([params, getPublicSettings()]);
  return <DrawerReportView id={id} businessName={businessName} />;
}
