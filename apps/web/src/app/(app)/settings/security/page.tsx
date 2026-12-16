import type { Metadata } from "next";
import { SecuritySettingsView } from "./view";

export const metadata: Metadata = { title: "Security policy" };

export default function Page() {
  return <SecuritySettingsView />;
}
