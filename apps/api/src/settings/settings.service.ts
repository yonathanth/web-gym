import { Injectable } from "@nestjs/common";
import {
  businessSettingsSchema,
  DEFAULT_BUSINESS_SETTINGS,
  DEFAULT_FEATURE_SETTINGS,
  DEFAULT_MONEY_SETTINGS,
  DEFAULT_RECEIPT_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_THEME_COLOR,
  featureSettingsSchema,
  hexColorSchema,
  moneySettingsSchema,
  receiptSettingsSchema,
  securitySettingsSchema,
  type AllSettings,
  type AppSettings,
  type PublicSettingsResponse,
  type SecuritySettings,
  type SettingsSection,
} from "@gym/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SETTING_KEYS } from "./settings.keys.js";

const CACHE_MS = 5_000;
const detailsSchema = businessSettingsSchema.omit({ name: true });

function read<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

@Injectable()
export class SettingsService {
  private cache: { at: number; value: AllSettings } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async all(): Promise<AllSettings> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.value;
    const rows = await this.prisma.setting.findMany({ where: { key: { in: Object.values(SETTING_KEYS) } } });
    const v = (key: string) => rows.find((r) => r.key === key)?.value;
    const detailDefaults = detailsSchema.parse({});
    const value: AllSettings = {
      business: {
        name: read(z.string().trim().min(1).max(80), v(SETTING_KEYS.businessName), DEFAULT_BUSINESS_SETTINGS.name),
        ...read(detailsSchema, v(SETTING_KEYS.businessDetails), detailDefaults),
      },
      receipt: read(receiptSettingsSchema, v(SETTING_KEYS.receipt), DEFAULT_RECEIPT_SETTINGS),
      money: read(
        moneySettingsSchema,
        { defaultVatBp: v(SETTING_KEYS.defaultVat) ?? DEFAULT_MONEY_SETTINGS.defaultVatBp, approvalThreshold: v(SETTING_KEYS.approvalThreshold) ?? DEFAULT_MONEY_SETTINGS.approvalThreshold },
        DEFAULT_MONEY_SETTINGS,
      ),
      theme: { color: read(hexColorSchema, v(SETTING_KEYS.themeColor), DEFAULT_THEME_COLOR) },
      security: read(securitySettingsSchema, v(SETTING_KEYS.security), DEFAULT_SECURITY_SETTINGS),
      features: read(featureSettingsSchema, v(SETTING_KEYS.features), DEFAULT_FEATURE_SETTINGS),
    };
    this.cache = { at: Date.now(), value };
    return value;
  }

  invalidate() {
    this.cache = null;
  }

  async getPublic(): Promise<PublicSettingsResponse> {
    const s = await this.all();
    return { businessName: s.business.name, themeColor: s.theme.color };
  }

  async app(): Promise<AppSettings> {
    const s = await this.all();
    return { business: s.business, receipt: s.receipt, defaultVatBp: s.money.defaultVatBp, approvalThreshold: s.money.approvalThreshold, passwordMinLength: s.security.passwordMinLength, mfaForAdmins: s.security.mfaForAdmins, features: s.features };
  }

  async approvalThreshold(): Promise<number> {
    return (await this.all()).money.approvalThreshold;
  }

  async defaultVatBp(): Promise<number> {
    return (await this.all()).money.defaultVatBp;
  }

  async checkInEnabled(): Promise<boolean> {
    return (await this.all()).features.checkIn;
  }

  async security(): Promise<SecuritySettings> {
    return (await this.all()).security;
  }

  async update<S extends SettingsSection>(section: S, value: AllSettings[S], auth: AuthContext): Promise<AllSettings> {
    const before = (await this.all())[section];
    const writes: [string, unknown][] = [];
    if (section === "business") {
      const { name, ...details } = value as AllSettings["business"];
      writes.push([SETTING_KEYS.businessName, name], [SETTING_KEYS.businessDetails, details]);
    } else if (section === "money") {
      const m = value as AllSettings["money"];
      writes.push([SETTING_KEYS.defaultVat, m.defaultVatBp], [SETTING_KEYS.approvalThreshold, m.approvalThreshold]);
    } else if (section === "theme") {
      writes.push([SETTING_KEYS.themeColor, (value as AllSettings["theme"]).color]);
    } else if (section === "receipt") {
      writes.push([SETTING_KEYS.receipt, value]);
    } else if (section === "features") {
      writes.push([SETTING_KEYS.features, value]);
    } else {
      writes.push([SETTING_KEYS.security, value]);
    }
    await this.prisma.$transaction(async (tx) => {
      for (const [key, v] of writes) {
        const json = v as object;
        await tx.setting.upsert({ where: { key }, create: { key, value: json, updatedBy: auth.user.id }, update: { value: json, updatedBy: auth.user.id } });
      }
      await this.audit.record({ action: `settings.${section}`, entityType: "settings", entityId: section, before, after: value }, tx);
    });
    this.invalidate();
    return this.all();
  }
}
