import type { Metadata } from "next";
import { BusinessSettingsView } from "./view";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <BusinessSettingsView />;
}
