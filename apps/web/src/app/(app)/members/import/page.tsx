import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { ImportView } from "./import-view";

export const metadata: Metadata = { title: "Import past members" };

export default function ImportPage() {
  return (
    <PermissionGate anyOf={["settings.manage"]}>
      <ImportView />
    </PermissionGate>
  );
}
