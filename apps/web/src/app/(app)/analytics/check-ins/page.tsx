import type { Metadata } from "next";
import { CheckInsView } from "./view";

export const metadata: Metadata = { title: "Check-in report" };

export default function Page() {
  return <CheckInsView />;
}
