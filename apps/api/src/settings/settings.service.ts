import { Injectable } from "@nestjs/common";
import { DEFAULT_APPROVAL_THRESHOLD, DEFAULT_THEME_COLOR, MAX_PRICE_SANTIM, hexColorSchema, type PublicSettingsResponse } from "@gym/shared";
import { z } from "zod";
import { PrismaService } from "../prisma/prisma.service.js";
import { SETTING_KEYS } from "./settings.keys.js";

const businessNameSchema = z.string().trim().min(1).max(80);

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getPublic(): Promise<PublicSettingsResponse> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: [SETTING_KEYS.businessName, SETTING_KEYS.themeColor] } },
    });
    const value = (key: string) => rows.find((r) => r.key === key)?.value;
    const theme = hexColorSchema.safeParse(value(SETTING_KEYS.themeColor));
    const name = businessNameSchema.safeParse(value(SETTING_KEYS.businessName));
    return {
      businessName: name.success ? name.data : "Web Gym",
      themeColor: theme.success ? theme.data : DEFAULT_THEME_COLOR,
    };
  }

  async approvalThreshold(): Promise<number> {
    const row = await this.prisma.setting.findUnique({ where: { key: SETTING_KEYS.approvalThreshold } });
    const parsed = z.number().int().min(0).max(MAX_PRICE_SANTIM).safeParse(row?.value);
    return parsed.success ? parsed.data : DEFAULT_APPROVAL_THRESHOLD;
  }
}
