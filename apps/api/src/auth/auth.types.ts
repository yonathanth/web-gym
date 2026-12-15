import type { Permission, RoleRef, SessionRestriction } from "@gym/shared";

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  roles: RoleRef[];
  isOwner: boolean;
  permissions: Permission[];
  permissionSet: ReadonlySet<Permission>;
  mfaRequired: boolean;
};

export type AuthContext = {
  user: AuthUser;
  sessionId: string;
  restrictions: SessionRestriction[];
};
