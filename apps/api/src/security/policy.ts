const MINUTE = 60_000;

export const SECURITY_POLICY = {
  accessTokenTtlMs: 15 * MINUTE,
  sessionIdleMs: 30 * MINUTE,
  sessionMaxMs: 12 * 60 * MINUTE,
  refreshGraceMs: 30_000,
  lastSeenWriteIntervalMs: MINUTE,
  lockoutThreshold: 5,
  lockoutBaseMs: 15 * MINUTE,
  lockoutMaxMs: 24 * 60 * MINUTE,
  mfaChallengeTtlMs: 5 * MINUTE,
  mfaChallengeMaxAttempts: 5,
  recoveryCodeCount: 10,
} as const;

export function lockoutDuration(failedCount: number): number | null {
  const { lockoutThreshold, lockoutBaseMs, lockoutMaxMs } = SECURITY_POLICY;
  if (failedCount < lockoutThreshold || failedCount % lockoutThreshold !== 0) return null;
  const tier = failedCount / lockoutThreshold - 1;
  return Math.min(lockoutBaseMs * 2 ** tier, lockoutMaxMs);
}
