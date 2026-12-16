import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { ApprovalInput, Me, MfaSetupResponse, Permission, SessionRestriction } from "@gym/shared";
import QRCode from "qrcode";
import { AuditService } from "../audit/audit.service.js";
import { ENV } from "../config/config.module.js";
import type { Env } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { CryptoService, randomCode, randomToken, sha256 } from "../security/crypto.service.js";
import { PasswordService } from "../security/password.service.js";
import { lockoutDuration, SECURITY_POLICY } from "../security/policy.js";
import { generateTotpSecret, otpauthUrl, verifyTotp } from "../security/totp.js";
import type { AuthContext, AuthUser } from "./auth.types.js";
import { SettingsService } from "../settings/settings.service.js";
import { SessionService, toAuthUser, userWithRoles, type SessionTokens } from "./session.service.js";

const INVALID_CREDENTIALS = "Invalid email or password.";

export type LoginOutcome = { kind: "session"; tokens: SessionTokens; me: Me } | { kind: "mfa"; challenge: string; expiresAt: Date };

export function restrictionsFor(user: Pick<AuthUser, "mustChangePassword" | "mfaRequired" | "mfaEnabled">): SessionRestriction[] {
  const restrictions: SessionRestriction[] = [];
  if (user.mustChangePassword) restrictions.push("password_change");
  if (user.mfaRequired && !user.mfaEnabled) restrictions.push("mfa_setup");
  return restrictions;
}

export function toMe(user: AuthUser, sessionId: string): Me {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    roles: user.roles,
    permissions: user.permissions,
    isOwner: user.isOwner,
    mfaEnabled: user.mfaEnabled,
    mfaRequired: user.mfaRequired,
    restrictions: restrictionsFor(user),
    sessionId,
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async loadAuthUser(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: userWithRoles });
    return toAuthUser(user, (await this.settings.security()).mfaForAll);
  }

  private async registerFailure(userId: string, reason: string) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginCount: { increment: 1 } },
      select: { failedLoginCount: true },
    });
    const lockMs = lockoutDuration(user.failedLoginCount, (await this.settings.security()).lockoutThreshold);
    if (lockMs) {
      await this.prisma.user.update({ where: { id: userId }, data: { lockedUntil: new Date(Date.now() + lockMs) } });
      await this.audit.record({ action: "auth.locked", entityType: "user", entityId: userId, actorId: userId, meta: { failedLoginCount: user.failedLoginCount, minutes: lockMs / 60_000 } });
    }
    await this.audit.record({ action: "auth.login_failed", entityType: "user", entityId: userId, actorId: userId, meta: { reason } });
  }

  private assertNotLocked(user: { lockedUntil: Date | null }) {
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      throw new HttpException(
        { message: `Too many failed attempts. This account is locked for ${minutes} more minute${minutes === 1 ? "" : "s"}.`, code: "locked" },
        HttpStatus.LOCKED,
      );
    }
  }

  private async startSession(userId: string, mfaVerified: boolean): Promise<{ tokens: SessionTokens; me: Me }> {
    const { id, tokens } = await this.sessions.create(userId, mfaVerified);
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null } });
    await this.audit.record({ action: "auth.login", entityType: "session", entityId: id, actorId: userId, meta: { mfa: mfaVerified } });
    return { tokens, me: toMe(await this.loadAuthUser(userId), id) };
  }

  async login(email: string, password: string): Promise<LoginOutcome> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const valid = await this.passwords.verify(user?.passwordHash ?? null, password);

    if (!user) {
      await this.audit.record({ action: "auth.login_failed", actorId: null, meta: { reason: "unknown_email", email } });
      throw new UnauthorizedException({ message: INVALID_CREDENTIALS, code: "invalid_credentials" });
    }
    this.assertNotLocked(user);
    if (user.status !== "active") {
      await this.audit.record({ action: "auth.login_failed", entityType: "user", entityId: user.id, actorId: user.id, meta: { reason: "disabled" } });
      throw new UnauthorizedException({ message: INVALID_CREDENTIALS, code: "invalid_credentials" });
    }
    if (!valid) {
      await this.registerFailure(user.id, "bad_password");
      throw new UnauthorizedException({ message: INVALID_CREDENTIALS, code: "invalid_credentials" });
    }

    if (user.mfaEnabledAt) {
      const challenge = randomToken();
      const expiresAt = new Date(Date.now() + SECURITY_POLICY.mfaChallengeTtlMs);
      await this.prisma.mfaChallenge.deleteMany({ where: { userId: user.id } });
      await this.prisma.mfaChallenge.create({ data: { userId: user.id, tokenHash: sha256(challenge), expiresAt } });
      await this.audit.record({ action: "auth.mfa_challenge", entityType: "user", entityId: user.id, actorId: user.id });
      return { kind: "mfa", challenge, expiresAt };
    }

    return { kind: "session", ...(await this.startSession(user.id, false)) };
  }

  async verifyApprover(input: ApprovalInput | undefined, requesterId: string, permission: Permission): Promise<{ id: string; fullName: string }> {
    const denied = (message: string) => new ForbiddenException({ message, code: "approval_invalid" });
    if (!input) throw new ForbiddenException({ message: "This needs a second person to approve it.", code: "approval_required" });
    const user = await this.prisma.user.findUnique({ where: { email: input.email.trim().toLowerCase() } });
    const valid = await this.passwords.verify(user?.passwordHash ?? null, input.password);
    if (!user || user.status !== "active") throw denied("Approver email or password is wrong.");
    this.assertNotLocked(user);
    if (!valid) {
      await this.registerFailure(user.id, "bad_approval_password");
      throw denied("Approver email or password is wrong.");
    }
    if (user.mfaSecretEnc) {
      if (!input.code) throw new ForbiddenException({ message: "The approver must enter their authenticator code.", code: "approval_code_required" });
      const step = verifyTotp(this.crypto.decrypt(user.mfaSecretEnc), input.code, user.mfaLastStep === null ? null : Number(user.mfaLastStep));
      if (step === null) {
        await this.registerFailure(user.id, "bad_approval_totp");
        throw denied("That authenticator code isn't right.");
      }
      await this.prisma.user.update({ where: { id: user.id }, data: { mfaLastStep: BigInt(step) } });
    }
    if (user.id === requesterId) throw denied("Someone else has to approve this.");
    const approver = await this.loadAuthUser(user.id);
    if (!approver.permissionSet.has(permission)) throw denied(`${approver.fullName} isn't allowed to approve this.`);
    if (user.failedLoginCount > 0) await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0 } });
    return { id: approver.id, fullName: approver.fullName };
  }

  async verifyMfa(challengeToken: string | undefined, input: { code: string } | { recoveryCode: string }) {
    const expired = () => new UnauthorizedException({ message: "Your sign-in attempt expired. Sign in again.", code: "mfa_expired" });
    if (!challengeToken) throw expired();
    const challenge = await this.prisma.mfaChallenge.findUnique({ where: { tokenHash: sha256(challengeToken) }, include: { user: true } });
    if (!challenge || challenge.expiresAt.getTime() < Date.now() || challenge.attempts >= SECURITY_POLICY.mfaChallengeMaxAttempts) throw expired();
    const { user } = challenge;
    this.assertNotLocked(user);
    if (user.status !== "active" || !user.mfaSecretEnc) throw expired();

    let ok = false;
    let method: "totp" | "recovery_code" = "totp";
    if ("code" in input) {
      const step = verifyTotp(this.crypto.decrypt(user.mfaSecretEnc), input.code, user.mfaLastStep === null ? null : Number(user.mfaLastStep));
      if (step !== null) {
        ok = true;
        await this.prisma.user.update({ where: { id: user.id }, data: { mfaLastStep: BigInt(step) } });
      }
    } else {
      method = "recovery_code";
      const used = await this.prisma.recoveryCode.updateMany({
        where: { userId: user.id, codeHash: sha256(input.recoveryCode), usedAt: null },
        data: { usedAt: new Date() },
      });
      ok = used.count === 1;
    }

    if (!ok) {
      await this.prisma.mfaChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
      await this.registerFailure(user.id, `bad_${method}`);
      throw new UnauthorizedException({ message: method === "totp" ? "That code isn't right. Check your authenticator app." : "That recovery code isn't valid.", code: "mfa_invalid" });
    }

    await this.prisma.mfaChallenge.delete({ where: { id: challenge.id } });
    if (method === "recovery_code") {
      const remaining = await this.prisma.recoveryCode.count({ where: { userId: user.id, usedAt: null } });
      await this.audit.record({ action: "auth.recovery_code_used", entityType: "user", entityId: user.id, actorId: user.id, meta: { remaining } });
    }
    return this.startSession(user.id, true);
  }

  async me(auth: AuthContext): Promise<Me> {
    return toMe(auth.user, auth.sessionId);
  }

  async changePassword(auth: AuthContext, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (!(await this.passwords.verify(user.passwordHash, currentPassword))) {
      await this.registerFailure(user.id, "bad_password_on_change");
      throw new BadRequestException({ message: "Your current password is incorrect.", code: "invalid_password" });
    }
    await this.passwords.assertPolicy(newPassword, { email: user.email, fullName: user.fullName });
    await this.passwords.assertNotReused(user.id, user.passwordHash, newPassword);
    const passwordHash = await this.passwords.hash(newPassword);

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordHistory.create({ data: { userId: user.id, hash: user.passwordHash } });
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false, failedLoginCount: 0 } });
      const revoked = await this.sessions.revokeAllForUser(user.id, "password_changed", auth.sessionId, tx);
      await this.audit.record({ action: "auth.password_changed", entityType: "user", entityId: user.id, meta: { otherSessionsRevoked: revoked } }, tx);
    });
    return toMe(await this.loadAuthUser(user.id), auth.sessionId);
  }

  async startMfaSetup(auth: AuthContext): Promise<MfaSetupResponse> {
    if (auth.user.mfaEnabled) throw new BadRequestException({ message: "Two-step sign-in is already on.", code: "mfa_enabled" });
    const secret = generateTotpSecret();
    await this.prisma.user.update({ where: { id: auth.user.id }, data: { mfaPendingEnc: this.crypto.encrypt(secret) } });
    const url = otpauthUrl(secret, auth.user.email, this.env.MFA_ISSUER);
    const qrDataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 240 });
    return { secret, otpauthUrl: url, qrDataUrl };
  }

  private async issueRecoveryCodes(userId: string, tx: Prisma.TransactionClient): Promise<string[]> {
    const codes = Array.from({ length: SECURITY_POLICY.recoveryCodeCount }, () => randomCode(10));
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: sha256(c) })) });
    return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
  }

  async enableMfa(auth: AuthContext, code: string): Promise<{ recoveryCodes: string[]; me: Me }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (user.mfaEnabledAt) throw new BadRequestException({ message: "Two-step sign-in is already on.", code: "mfa_enabled" });
    if (!user.mfaPendingEnc) throw new BadRequestException({ message: "Start the setup again.", code: "mfa_not_started" });
    const step = verifyTotp(this.crypto.decrypt(user.mfaPendingEnc), code, null);
    if (step === null) throw new BadRequestException({ message: "That code isn't right. Check the time on your phone and try again.", code: "mfa_invalid" });

    const recoveryCodes = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { mfaSecretEnc: user.mfaPendingEnc, mfaPendingEnc: null, mfaEnabledAt: new Date(), mfaLastStep: BigInt(step) },
      });
      await tx.session.update({ where: { id: auth.sessionId }, data: { mfaVerified: true } });
      await this.sessions.revokeAllForUser(user.id, "mfa_enabled", auth.sessionId, tx);
      const codes = await this.issueRecoveryCodes(user.id, tx);
      await this.audit.record({ action: "auth.mfa_enabled", entityType: "user", entityId: user.id }, tx);
      return codes;
    });
    return { recoveryCodes, me: toMe(await this.loadAuthUser(user.id), auth.sessionId) };
  }

  async disableMfa(auth: AuthContext, password: string, code: string): Promise<Me> {
    if (auth.user.mfaRequired) throw new ForbiddenException({ message: "Your role requires two-step sign-in, so it can't be turned off.", code: "mfa_required" });
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (!user.mfaSecretEnc) throw new BadRequestException({ message: "Two-step sign-in is already off.", code: "mfa_disabled" });
    const passwordOk = await this.passwords.verify(user.passwordHash, password);
    const step = verifyTotp(this.crypto.decrypt(user.mfaSecretEnc), code, user.mfaLastStep === null ? null : Number(user.mfaLastStep));
    if (!passwordOk || step === null) {
      await this.registerFailure(user.id, "bad_mfa_disable");
      throw new BadRequestException({ message: "Your password or code is incorrect.", code: "invalid_confirmation" });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { mfaSecretEnc: null, mfaPendingEnc: null, mfaEnabledAt: null, mfaLastStep: null } });
      await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
      await this.audit.record({ action: "auth.mfa_disabled", entityType: "user", entityId: user.id }, tx);
    });
    return toMe(await this.loadAuthUser(user.id), auth.sessionId);
  }

  async regenerateRecoveryCodes(auth: AuthContext, password: string): Promise<string[]> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (!user.mfaEnabledAt) throw new BadRequestException({ message: "Turn on two-step sign-in first.", code: "mfa_disabled" });
    if (!(await this.passwords.verify(user.passwordHash, password))) {
      await this.registerFailure(user.id, "bad_password_on_recovery_codes");
      throw new BadRequestException({ message: "Your password is incorrect.", code: "invalid_password" });
    }
    return this.prisma.$transaction(async (tx) => {
      const codes = await this.issueRecoveryCodes(user.id, tx);
      await this.audit.record({ action: "auth.recovery_codes_regenerated", entityType: "user", entityId: user.id }, tx);
      return codes;
    });
  }

  async recoveryCodesLeft(userId: string): Promise<number> {
    return this.prisma.recoveryCode.count({ where: { userId, usedAt: null } });
  }
}
