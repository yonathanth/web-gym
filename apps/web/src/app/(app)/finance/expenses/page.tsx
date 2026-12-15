import type { Metadata } from "next";
import { PermissionGate } from "@/components/auth/permission-gate";
import { ExpensesView } from "./expenses-view";

export const metadata: Metadata = { title: "Expenses" };

export default function ExpensesPage() {
  return (
    <PermissionGate anyOf={["finance.view", "expenses.manage"]}>
      <ExpensesView />
    </PermissionGate>
  );
}
