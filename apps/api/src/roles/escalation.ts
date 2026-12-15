import { ForbiddenException } from "@nestjs/common";
import type { AuthUser } from "../auth/auth.types.js";

export function assertCanGrant(actor: AuthUser, permissions: readonly string[], action = "grant") {
  if (actor.isOwner) return;
  const beyond = permissions.filter((p) => !actor.permissionSet.has(p as never));
  if (beyond.length) {
    throw new ForbiddenException({
      message: `You can't ${action} permissions you don't have yourself: ${beyond.join(", ")}.`,
      code: "privilege_escalation",
    });
  }
}
