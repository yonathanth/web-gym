import { BadRequestException, Injectable } from "@nestjs/common";
import { hash, verify } from "@node-rs/argon2";
import { PASSWORD_HISTORY_DEPTH, passwordProblems, type PasswordContext } from "@gym/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { randomToken } from "./crypto.service.js";

@Injectable()
export class PasswordService {
  private readonly dummyHash = hash(randomToken());

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  hash(password: string): Promise<string> {
    return hash(password);
  }

  async verify(passwordHash: string | null, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash ?? (await this.dummyHash), password);
    } catch {
      return false;
    }
  }

  async assertPolicy(password: string, context: PasswordContext) {
    const problems = passwordProblems(password, context, (await this.settings.security()).passwordMinLength);
    if (problems.length) throw new BadRequestException({ message: problems.join(" "), code: "password_policy" });
  }

  async assertNotReused(userId: string, currentHash: string, password: string) {
    const history = await this.prisma.passwordHistory.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: PASSWORD_HISTORY_DEPTH,
      select: { hash: true },
    });
    for (const previous of [currentHash, ...history.map((h) => h.hash)]) {
      if (await this.verify(previous, password)) {
        throw new BadRequestException({
          message: `Choose a password you haven't used in your last ${PASSWORD_HISTORY_DEPTH} changes.`,
          code: "password_reused",
        });
      }
    }
  }
}
