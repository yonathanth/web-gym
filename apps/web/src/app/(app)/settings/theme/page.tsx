import type { Metadata } from "next";
import { ThemeSettingsView } from "./view";

export const metadata: Metadata = { title: "Theme" };

export default function Page() {
  return <ThemeSettingsView />;
}
