import { Body, Controller, Get, Header, Param, Put } from "@nestjs/common";
import {
  businessSettingsSchema,
  featureSettingsSchema,
  moneySettingsSchema,
  receiptSettingsSchema,
  securitySettingsSchema,
  SETTINGS_SECTIONS,
  themeSettingsSchema,
  type AllSettings,
  type AppSettings,
  type PublicSettingsResponse,
  type SettingsSection,
} from "@gym/shared";
import { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { AllowRestricted, Authenticated, CurrentAuth, Public, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { SettingsService } from "./settings.service.js";

const SCHEMAS = {
  business: businessSettingsSchema,
  receipt: receiptSettingsSchema,
  money: moneySettingsSchema,
  theme: themeSettingsSchema,
  security: securitySettingsSchema,
  features: featureSettingsSchema,
} satisfies Record<SettingsSection, z.ZodType>;

@Controller("settings")
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public()
  @Get("public")
  @Header("Cache-Control", "no-store")
  getPublic(): Promise<PublicSettingsResponse> {
    return this.settings.getPublic();
  }

  @Authenticated()
  @AllowRestricted("password_change", "mfa_setup")
  @Get("app")
  app(): Promise<AppSettings> {
    return this.settings.app();
  }

  @RequirePermission("settings.manage")
  @Get()
  all(): Promise<AllSettings> {
    return this.settings.all();
  }

  @RequirePermission("settings.manage")
  @Put(":section")
  update(@Param("section", new ZodPipe(z.enum(SETTINGS_SECTIONS))) section: SettingsSection, @Body() body: unknown, @CurrentAuth() auth: AuthContext): Promise<AllSettings> {
    const value = new ZodPipe(SCHEMAS[section]).transform(body);
    return this.settings.update(section, value as AllSettings[typeof section], auth);
  }
}
