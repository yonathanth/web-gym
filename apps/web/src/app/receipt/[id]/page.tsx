import type { Metadata } from "next";
import { getPublicSettings } from "@/lib/server-api";
import { ReceiptView } from "./receipt-view";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { businessName }] = await Promise.all([params, getPublicSettings()]);
  return <ReceiptView id={id} businessName={businessName} />;
}
