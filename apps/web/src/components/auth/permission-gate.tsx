"use client";

import type { Permission } from "@gym/shared";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { useCan } from "@/lib/session";
import { EmptyState } from "../ui/feedback";

export function PermissionGate({ anyOf, children }: { anyOf: Permission[]; children: ReactNode }) {
  const can = useCan();
  if (!can(anyOf, "any")) {
    return <EmptyState icon={<Lock />} title="You don't have access to this page" body="Ask an owner or manager to give your role access if you need it." />;
  }
  return <>{children}</>;
}
