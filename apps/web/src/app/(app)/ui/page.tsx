import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UiKit } from "./ui-kit";

export const metadata: Metadata = { title: "UI kit" };

export default function UiKitPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UiKit />;
}
