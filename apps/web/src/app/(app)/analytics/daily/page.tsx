import type { Metadata } from "next";
import { DailyView } from "./view";

export const metadata: Metadata = { title: "Daily sales" };

export default function Page() {
  return <DailyView />;
}
