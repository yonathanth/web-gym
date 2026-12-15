"use client";

import { useQuery } from "@tanstack/react-query";
import type { RoleSummary } from "@gym/shared";
import Link from "next/link";
import { Skeleton } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { RoleEditor } from "../role-editor";

export function RoleDetail({ id }: { id: string }) {
  const role = useQuery({ queryKey: ["roles", id], queryFn: () => api<RoleSummary>(`/roles/${id}`) });
  if (role.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (!role.data) {
    return (
      <EmptyState
        title="Role not found"
        body={(role.error as ApiError | null)?.message}
        action={
          <Link href="/roles" className="text-sm font-medium text-brand-ink">
            Back to roles
          </Link>
        }
      />
    );
  }
  return <RoleEditor key={role.data.updatedAt} role={role.data} />;
}
