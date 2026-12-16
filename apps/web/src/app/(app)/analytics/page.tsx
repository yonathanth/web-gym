import type { Metadata } from "next";
import { OverviewView } from "./overview-view";

export const metadata: Metadata = { title: "Analytics" };

export default function AnalyticsPage() {
  return <OverviewView />;
}
