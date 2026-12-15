import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PermissionGate } from "@/components/auth/permission-gate";
import { PageHeader } from "@/components/ui/card";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "New product" };

export default function NewProductPage() {
  return (
    <PermissionGate anyOf={["catalog.manage"]}>
      <Link href="/inventory" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Inventory
      </Link>
      <PageHeader title="New product" subtitle="Stock starts at zero. Receive stock after creating it." />
      <div className="max-w-2xl">
        <ProductForm />
      </div>
    </PermissionGate>
  );
}
