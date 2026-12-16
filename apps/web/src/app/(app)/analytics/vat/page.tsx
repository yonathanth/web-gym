import type { Metadata } from "next";
import { VatView } from "./view";

export const metadata: Metadata = { title: "VAT report" };

export default function Page() {
  return <VatView />;
}
