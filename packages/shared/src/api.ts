import type { Permission } from "./permissions.js";
import type { UserStatus } from "./schemas.js";

export type HealthResponse = {
  status: "ok" | "degraded";
  database: "up" | "down";
  time: string;
};

export type PublicSettingsResponse = {
  businessName: string;
  themeColor: string;
};

export type ApiErrorResponse = {
  statusCode: number;
  error: string;
  message: string;
  code?: string;
  requestId?: string;
};

export type RoleRef = { id: string; name: string; isOwner: boolean };

export type SessionRestriction = "password_change" | "mfa_setup";

export type Me = {
  id: string;
  email: string;
  fullName: string;
  roles: RoleRef[];
  permissions: Permission[];
  isOwner: boolean;
  mfaEnabled: boolean;
  mfaRequired: boolean;
  restrictions: SessionRestriction[];
  sessionId: string;
};

export type LoginResponse = { status: "ok"; me: Me } | { status: "mfa_required" };

export type MfaSetupResponse = { secret: string; otpauthUrl: string; qrDataUrl: string };
export type RecoveryCodesResponse = { recoveryCodes: string[] };

export type SessionInfo = {
  id: string;
  current: boolean;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
};

export type UserSummary = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  status: UserStatus;
  roles: RoleRef[];
  mfaEnabled: boolean;
  locked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

export type UserDetail = UserSummary & {
  mustChangePassword: boolean;
  failedLoginCount: number;
  lockedUntil: string | null;
  passwordChangedAt: string | null;
  activeSessions: number;
};

export type TemporaryPasswordResponse = { user: UserDetail; temporaryPassword: string };

export type RoleSummary = {
  id: string;
  name: string;
  description: string;
  isOwner: boolean;
  isSystem: boolean;
  permissions: Permission[];
  userCount: number;
  updatedAt: string;
};

export type AuditEntry = {
  id: number;
  at: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  actor: { id: string; fullName: string; email: string } | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  before: unknown;
  after: unknown;
  meta: unknown;
};

export type AuditPage = { entries: AuditEntry[]; nextCursor: number | null };

export type AuditVerifyResponse = { ok: boolean; checked: number; brokenAt: number | null };
