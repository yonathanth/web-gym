import { z } from "zod";

const base64Key = z
  .string()
  .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 random bytes, base64 encoded (openssl rand -base64 32)");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_HOST: z.union([z.ipv4(), z.ipv6(), z.literal("localhost")]).default("127.0.0.1"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    WEB_ORIGIN: z.url(),
    TRUST_PROXY: z.enum(["loopback", "uniquelocal"]).default("loopback"),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(60).max(5000).default(300),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    DATA_ENCRYPTION_KEY: base64Key,
    FISCAL_PROVIDER: z.enum(["none", "manual", "simulator"]).default("none"),
    FISCAL_SIMULATOR_MODE: z.enum(["ok", "down", "reject", "timeout", "late_rrn"]).default("ok"),
    BACKUP_STATUS_FILE: z.string().trim().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    if (env.FISCAL_PROVIDER === "simulator") {
      ctx.addIssue({ code: "custom", path: ["FISCAL_PROVIDER"], message: "the simulator issues fake receipts and can't run in production" });
    }
    if (!env.WEB_ORIGIN.startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: ["WEB_ORIGIN"], message: "must use https in production" });
    }
    const password = new URL(env.DATABASE_URL).password;
    if (password.length < 16 || /change-me/i.test(password)) {
      ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "database password is weak or a placeholder" });
    }
    if (new Set(Buffer.from(env.DATA_ENCRYPTION_KEY, "base64")).size < 8) {
      ctx.addIssue({ code: "custom", path: ["DATA_ENCRYPTION_KEY"], message: "looks like a placeholder, generate a random key" });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
