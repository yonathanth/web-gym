"use client";

import { useQuery } from "@tanstack/react-query";
import { ALL_PERMISSIONS, SENSITIVE_PERMISSIONS, type RoleSummary } from "@gym/shared";
import { Crown, Plus, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { Badge, ButtonLink, Card, IconTile, PageHeader, Skeleton } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { api, type ApiError } from "@/lib/api";
import { useCan } from "@/lib/session";

function RoleCard({ role }: { role: RoleSummary }) {
  const sensitive = role.permissions.filter((p) => SENSITIVE_PERMISSIONS.has(p)).length;
  return (
    <Link href={`/roles/${role.id}`} className="group">
      <Card className="h-full transition-colors group-hover:border-neutral-300">
        <div className="flex items-start gap-3">
          <IconTile tone={role.isOwner ? "neutral" : "brand"}>{role.isOwner ? <Crown /> : <ShieldCheck />}</IconTile>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold">{role.name}</h2>
              {role.isOwner ? <Badge tone="ink">Full access</Badge> : role.isSystem && <Badge>Built-in</Badge>}
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-hint">{role.description || "No description"}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-hint">
          <span className="inline-flex items-center gap-1.5">
            <Users className="size-3.5" /> {role.userCount} user{role.userCount === 1 ? "" : "s"}
          </span>
          <span>{role.isOwner ? "All permissions" : `${role.permissions.length} of ${ALL_PERMISSIONS.length} permissions`}</span>
          {!role.isOwner && sensitive > 0 && <span className="text-warning">{sensitive} sensitive</span>}
        </div>
      </Card>
    </Link>
  );
}

export function RolesView() {
  const can = useCan();
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<RoleSummary[]>("/roles") });

  return (
    <>
      <PageHeader
        title="Roles"
        subtitle="A role is a set of permissions. Give users one or more roles."
        actions={
          can("roles.manage") && (
            <ButtonLink href="/roles/new" variant="brand">
              <Plus /> New role
            </ButtonLink>
          )
        }
      />
      {roles.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : roles.error ? (
        <Alert tone="danger">{(roles.error as ApiError).message}</Alert>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {roles.data?.map((role) => (
            <RoleCard key={role.id} role={role} />
          ))}
        </div>
      )}
    </>
  );
}
