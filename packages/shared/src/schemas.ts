import { z } from "zod";
import { PASSWORD_MAX_LENGTH } from "./password.js";
import { isPermission, type Permission } from "./permissions.js";

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));
const fullName = z.string().trim().min(2, "Enter a full name").max(100);
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ]{9,16}$/, "Enter a valid phone number")
  .transform((v) => v.replace(/\s/g, ""))
  .nullable()
  .optional();
const uuid = z.uuid();
const otp = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");
const recoveryCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{5}-?[A-Z0-9]{5}$/, "Enter a recovery code like ABCDE-12345")
  .transform((v) => v.replace("-", ""));
const password = z.string().min(1, "Enter a password").max(PASSWORD_MAX_LENGTH);

export const permissionSchema = z.string().refine(isPermission, "Unknown permission") as unknown as z.ZodType<Permission>;

export const loginSchema = z.object({ email, password });
export type LoginInput = z.infer<typeof loginSchema>;

export const mfaVerifySchema = z.union([z.object({ code: otp }), z.object({ recoveryCode })]);
export type MfaVerifyInput = z.input<typeof mfaVerifySchema>;

export const changePasswordSchema = z.object({ currentPassword: password, newPassword: password });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const mfaEnableSchema = z.object({ code: otp });
export const mfaDisableSchema = z.object({ password, code: otp });
export const passwordConfirmSchema = z.object({ password });

export const userStatusSchema = z.enum(["active", "disabled"]);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const createUserSchema = z.object({
  email,
  fullName,
  phone,
  roleIds: z.array(uuid).min(1, "Pick at least one role").max(20),
});
export type CreateUserInput = z.input<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    fullName,
    phone,
    roleIds: z.array(uuid).min(1, "Pick at least one role").max(20),
    status: userStatusSchema,
  })
  .partial();
export type UpdateUserInput = z.input<typeof updateUserSchema>;

export const userListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: userStatusSchema.optional(),
});

export const roleSchema = z.object({
  name: z.string().trim().min(2, "Enter a role name").max(50),
  description: z.string().trim().max(200).optional().default(""),
  permissions: z.array(permissionSchema).max(200).transform((p) => [...new Set(p)].sort()),
});
export type RoleInput = z.input<typeof roleSchema>;

export const auditQuerySchema = z.object({
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  action: z.string().trim().max(64).optional(),
  actorId: uuid.optional(),
  entityType: z.string().trim().max(64).optional(),
  entityId: z.string().trim().max(64).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type AuditQuery = z.input<typeof auditQuerySchema>;

export const AUDIT_EXPORT_MAX = 20_000;
export const auditExportQuerySchema = auditQuerySchema.omit({ cursor: true, limit: true });
