import type { Metadata } from "next";
import { MoneySettingsView } from "./view";

export const metadata: Metadata = { title: "VAT and approvals" };

export default function Page() {
  return <MoneySettingsView />;
}
