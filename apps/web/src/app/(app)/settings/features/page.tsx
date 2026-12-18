import type { Metadata } from "next";
import { FeatureSettingsView } from "./view";

export const metadata: Metadata = { title: "Features" };

export default function Page() {
  return <FeatureSettingsView />;
}
