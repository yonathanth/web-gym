"use client";

import type { RoleSummary } from "@gym/shared";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { useMe } from "@/lib/session";

export function RolePicker({ roles, value, onChange }: { roles: RoleSummary[]; value: string[]; onChange: (ids: string[]) => void }) {
  const me = useMe();
  const canAssign = (role: RoleSummary) => me.isOwner || (!role.isOwner && !role.permissions.includes("users.manage") && role.permissions.every((p) => me.permissions.includes(p)));

  return (
    <div className="-mx-3 flex flex-col">
      {roles.map((role) => {
        const allowed = canAssign(role);
        return (
          <Checkbox
            key={role.id}
            checked={value.includes(role.id)}
            disabled={!allowed && !value.includes(role.id)}
            onChange={(on) => onChange(on ? [...value, role.id] : value.filter((id) => id !== role.id))}
            label={role.name}
            aside={role.isOwner && <Badge tone="ink">Full access</Badge>}
            description={allowed ? role.description || `${role.permissions.length} permissions` : "Has permissions you don't have, so you can't assign it."}
          />
        );
      })}
    </div>
  );
}
