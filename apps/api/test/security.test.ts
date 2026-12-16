import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { chainHash } from "../src/audit/audit.service.js";
import { CryptoService } from "../src/security/crypto.service.js";
import { lockoutDuration } from "../src/security/policy.js";
import { base32Decode, base32Encode, hotp, verifyTotp } from "../src/security/totp.js";

const key = Buffer.alloc(32, 9).toString("base64");
const base = {
  DATABASE_URL: "postgresql://webgym:local-password@127.0.0.1:5435/webgym",
  WEB_ORIGIN: "http://localhost:3000",
  DATA_ENCRYPTION_KEY: key,
};

describe("parseEnv", () => {
  it("applies defaults in development", () => {
    const env = parseEnv({ ...base, NODE_ENV: undefined });
    expect(env.NODE_ENV).toBe("development");
    expect(env.API_PORT).toBe(4000);
  });

  it("rejects missing or malformed secrets", () => {
    expect(() => parseEnv({ WEB_ORIGIN: base.WEB_ORIGIN, DATA_ENCRYPTION_KEY: key })).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({ ...base, DATA_ENCRYPTION_KEY: "short" })).toThrow(/DATA_ENCRYPTION_KEY/);
  });

  it("refuses insecure production settings", () => {
    expect(() => parseEnv({ ...base, NODE_ENV: "production" })).toThrow(/WEB_ORIGIN[\s\S]*DATABASE_URL[\s\S]*DATA_ENCRYPTION_KEY/);
    const env = parseEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://webgym:Zq8w0vY3n1Lr5tKp9sXe@db:5432/webgym",
      WEB_ORIGIN: "https://gym.example.et",
      DATA_ENCRYPTION_KEY: Buffer.from(Array.from({ length: 32 }, (_, i) => i * 7)).toString("base64"),
    });
    expect(env.NODE_ENV).toBe("production");
  });
});

describe("TOTP", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));

  it("matches the RFC 6238 test vectors", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(hotp(secret, Math.floor(59 / 30))).toBe("287082");
    expect(hotp(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
  });

  it("accepts one step of drift and refuses replays", () => {
    const now = 1111111109_000;
    expect(verifyTotp(secret, "081804", null, now)).toBe(37037036);
    expect(verifyTotp(secret, "081804", 37037036, now)).toBeNull();
    expect(verifyTotp(secret, hotp(secret, 37037036 + 2), null, now)).toBeNull();
  });
});

describe("encryption", () => {
  it("round-trips and detects tampering", () => {
    const crypto = new CryptoService(parseEnv(base));
    const sealed = crypto.encrypt("JBSWY3DPEHPK3PXP");
    expect(sealed).not.toContain("JBSWY3DPEHPK3PXP");
    expect(crypto.decrypt(sealed)).toBe("JBSWY3DPEHPK3PXP");
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => crypto.decrypt(parts.join("."))).toThrow();
  });
});

describe("lockout", () => {
  it("locks every 5 failures with growing durations", () => {
    expect(lockoutDuration(4, 5)).toBeNull();
    expect(lockoutDuration(5, 5)).toBe(15 * 60_000);
    expect(lockoutDuration(6, 5)).toBeNull();
    expect(lockoutDuration(10, 5)).toBe(30 * 60_000);
    expect(lockoutDuration(100, 5)).toBe(24 * 60 * 60_000);
  });
});

describe("audit chain hash", () => {
  it("changes when any field changes", () => {
    const fields = {
      at: new Date("2026-12-15T10:00:00Z"),
      actorId: null,
      action: "user.create",
      entityType: "user",
      entityId: "1",
      before: null,
      after: { b: 2, a: 1 },
      meta: null,
      ip: "127.0.0.1",
      userAgent: null,
      requestId: null,
    };
    const hash = chainHash("0".repeat(64), fields);
    expect(chainHash("0".repeat(64), { ...fields, after: { a: 1, b: 2 } })).toBe(hash);
    expect(chainHash("0".repeat(64), { ...fields, after: { a: 1, b: 3 } })).not.toBe(hash);
    expect(chainHash("1".repeat(64), fields)).not.toBe(hash);
  });
});
