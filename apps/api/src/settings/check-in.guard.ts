import { ForbiddenException, Injectable, type CanActivate } from "@nestjs/common";
import { SettingsService } from "./settings.service.js";

@Injectable()
export class CheckInEnabledGuard implements CanActivate {
  constructor(private readonly settings: SettingsService) {}

  async canActivate(): Promise<boolean> {
    if (await this.settings.checkInEnabled()) return true;
    throw new ForbiddenException({ message: "Check-in is turned off in Settings.", code: "check_in_disabled" });
  }
}
