import { describe, expect, it } from "vitest";
import { passwordProblems } from "../src/password.js";
import { ALL_PERMISSIONS, isPermission, requiresMfa, SENSITIVE_PERMISSIONS } from "../src/permissions.js";
import { roleSchema } from "../src/schemas.js";

describe("passwordProblems", () => {
  it("accepts a strong password", () => {
    expect(passwordProblems("Tibs-and-Kitfo-2026")).toEqual([]);
  });

  it("rejects short, simple, common and personal passwords", () => {
    expect(passwordProblems("Short1!")).toContain("Use at least 12 characters.");
    expect(passwordProblems("alllowercaseletters")).toContain("Mix at least three of: lowercase, uppercase, numbers, symbols.");
    expect(passwordProblems("Password1234")).toContain("This password is too common.");
    expect(passwordProblems("Aaaaa-Strong-12")).toContain("Avoid repeating the same character 4 or more times.");
    expect(passwordProblems("Abebe-Strong-2026", { fullName: "Abebe Kebede" })).toContain("Don't include your name or email.");
  });
});

describe("permissions", () => {
  it("has unique keys and recognizes them", () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
    expect(isPermission("sales.void")).toBe(true);
    expect(isPermission("sales.everything")).toBe(false);
    expect(SENSITIVE_PERMISSIONS.has("sales.void")).toBe(true);
    expect(SENSITIVE_PERMISSIONS.has("sales.view")).toBe(false);
  });

  it("requires MFA for admin permissions", () => {
    expect(requiresMfa(["sales.create"])).toBe(false);
    expect(requiresMfa(["sales.create", "users.manage"])).toBe(true);
  });

  it("validates and dedupes role permissions", () => {
    expect(roleSchema.parse({ name: "Cashier", permissions: ["sales.create", "sales.view", "sales.create"] }).permissions).toEqual([
      "sales.create",
      "sales.view",
    ]);
    expect(roleSchema.safeParse({ name: "Bad", permissions: ["root.all"] }).success).toBe(false);
  });
});
