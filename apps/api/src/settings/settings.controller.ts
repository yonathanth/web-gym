import { Controller, Get, Header } from "@nestjs/common";
import { Public } from "../auth/decorators.js";
import type { PublicSettingsResponse } from "@gym/shared";
import { SettingsService } from "./settings.service.js";

@Controller("settings")
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public()
  @Get("public")
  @Header("Cache-Control", "no-store")
  getPublic(): Promise<PublicSettingsResponse> {
    return this.settings.getPublic();
  }
}
