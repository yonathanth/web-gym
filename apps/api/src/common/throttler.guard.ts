import { Injectable, type ExecutionContext } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { Request } from "express";

@Injectable()
export class ClientThrottlerGuard extends ThrottlerGuard {
  // Server-side rendering calls come straight from the web app with no X-Forwarded-For; browsers always come through the
  // reverse proxy, which sets it. Without this, every user's page loads would share one rate-limit bucket.
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const trusted = req.app.get("trust proxy fn") as (address: string, hop: number) => boolean;
    return !req.headers["x-forwarded-for"] && trusted(req.socket.remoteAddress ?? "", 0);
  }
}
