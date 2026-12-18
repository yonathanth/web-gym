export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_HISTORY_DEPTH = 5;

const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssw0rd", "p@ssword",
  "123456789012", "1234567890", "qwertyuiop", "qwerty123456", "1q2w3e4r5t6y", "1qaz2wsx3edc", "asdfghjkl",
  "iloveyou", "welcome", "welcome123", "welcome1234", "letmein", "letmein123", "admin", "admin123", "admin1234",
  "administrator", "changeme", "changeme123", "secret", "secret123", "default", "monkey", "dragon", "football",
  "baseball", "superman", "trustno1", "sunshine", "princess", "starwars", "whatever", "freedom", "master",
  "abc123456789", "abcdefghijkl", "aaaaaaaaaaaa", "000000000000", "111111111111", "123123123123",
  "ethiopia", "ethiopia123", "ethiopia1234", "addisababa", "addis123", "habesha", "selam", "selam123",
  "gym", "gym123", "gympassword", "fitness", "fitness123", "workout", "bodybuilding", "webgym", "webgym123", "elevate", "elevate123",
]);

export type PasswordContext = { email?: string; fullName?: string };

export function passwordProblems(password: string, context: PasswordContext = {}, minLength: number = PASSWORD_MIN_LENGTH): string[] {
  const problems: string[] = [];
  const min = Math.max(PASSWORD_MIN_LENGTH, minLength);
  if (password.length < min) problems.push(`Use at least ${min} characters.`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`Use at most ${PASSWORD_MAX_LENGTH} characters.`);

  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (classes < 3) problems.push("Mix at least three of: lowercase, uppercase, numbers, symbols.");

  const lower = password.toLowerCase();
  const stripped = lower.replace(/[^a-z0-9@]/g, "");
  if (COMMON.has(lower) || COMMON.has(stripped) || COMMON.has(stripped.replace(/\d+$/, ""))) {
    problems.push("This password is too common.");
  }
  if (/(.)\1{3,}/.test(password)) problems.push("Avoid repeating the same character 4 or more times.");

  const personal = [context.email?.split("@")[0], ...(context.fullName?.split(/\s+/) ?? [])]
    .map((s) => s?.toLowerCase().trim())
    .filter((s): s is string => !!s && s.length >= 3);
  if (personal.some((s) => lower.includes(s))) problems.push("Don't include your name or email.");

  return problems;
}
