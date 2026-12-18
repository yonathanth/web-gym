import { z } from "zod";
import { DEFAULT_APPROVAL_THRESHOLD } from "./finance.js";
import { DEFAULT_VAT_BP, MAX_PRICE_SANTIM } from "./inventory.js";
import { PASSWORD_MIN_LENGTH } from "./password.js";
import { DEFAULT_THEME_COLOR, hexColorSchema } from "./theme.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .default(null);

export const businessSettingsSchema = z.object({
  name: z.string().trim().min(1, "Enter the name staff and customers see").max(80),
  legalName: optionalText(120),
  tin: z
    .string()
    .trim()
    .regex(/^(\d{10})?$/, "A TIN is 10 digits")
    .transform((v) => v || null)
    .nullable()
    .default(null),
  vatNumber: optionalText(30),
  address: optionalText(200),
  phone: optionalText(30),
  email: z
    .union([z.email("Enter a valid email"), z.literal("")])
    .transform((v) => v || null)
    .nullable()
    .default(null),
});
export type BusinessSettings = z.output<typeof businessSettingsSchema>;

export const receiptSettingsSchema = z.object({
  footer: z.string().trim().max(300).default(""),
  showTin: z.boolean().default(true),
});
export type ReceiptSettings = z.output<typeof receiptSettingsSchema>;

export const moneySettingsSchema = z.object({
  defaultVatBp: z.number().int().min(0).max(5000),
  approvalThreshold: z.number().int().min(0).max(MAX_PRICE_SANTIM),
});
export type MoneySettings = z.output<typeof moneySettingsSchema>;

export const themeSettingsSchema = z.object({ color: hexColorSchema });

export const featureSettingsSchema = z.object({ checkIn: z.boolean() });
export type FeatureSettings = z.output<typeof featureSettingsSchema>;

export const SECURITY_LIMITS = {
  passwordMinLength: { min: PASSWORD_MIN_LENGTH, max: 32 },
  sessionIdleMinutes: { min: 5, max: 30 },
  sessionMaxHours: { min: 1, max: 12 },
  lockoutThreshold: { min: 3, max: 5 },
} as const;

const bounded = (k: keyof typeof SECURITY_LIMITS) => z.number().int().min(SECURITY_LIMITS[k].min).max(SECURITY_LIMITS[k].max);

export const securitySettingsSchema = z.object({
  passwordMinLength: bounded("passwordMinLength"),
  sessionIdleMinutes: bounded("sessionIdleMinutes"),
  sessionMaxHours: bounded("sessionMaxHours"),
  lockoutThreshold: bounded("lockoutThreshold"),
  mfaForAll: z.boolean(),
  mfaForAdmins: z.boolean().default(false),
});
export type SecuritySettings = z.output<typeof securitySettingsSchema>;

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  passwordMinLength: PASSWORD_MIN_LENGTH,
  sessionIdleMinutes: 30,
  sessionMaxHours: 12,
  lockoutThreshold: 5,
  mfaForAll: false,
  mfaForAdmins: false,
};

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = { name: "Elevate", legalName: null, tin: null, vatNumber: null, address: null, phone: null, email: null };
export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = { footer: "Thank you for training with us.", showTin: true };
export const DEFAULT_MONEY_SETTINGS: MoneySettings = { defaultVatBp: DEFAULT_VAT_BP, approvalThreshold: DEFAULT_APPROVAL_THRESHOLD };
export const DEFAULT_FEATURE_SETTINGS: FeatureSettings = { checkIn: false };

export type AllSettings = {
  business: BusinessSettings;
  receipt: ReceiptSettings;
  money: MoneySettings;
  theme: { color: string };
  security: SecuritySettings;
  features: FeatureSettings;
};

export type AppSettings = {
  business: BusinessSettings;
  receipt: ReceiptSettings;
  defaultVatBp: number;
  approvalThreshold: number;
  passwordMinLength: number;
  mfaForAdmins: boolean;
  features: FeatureSettings;
};

export const SETTINGS_SECTIONS = ["business", "receipt", "money", "theme", "security", "features"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const DEFAULT_THEME = { color: DEFAULT_THEME_COLOR };
