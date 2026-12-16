import type { Metadata } from "next";
import { MembershipsView } from "./view";

export const metadata: Metadata = { title: "Membership report" };

export default function Page() {
  return <MembershipsView />;
}
