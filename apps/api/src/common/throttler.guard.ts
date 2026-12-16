import { Injectable, type ExecutionContext } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { Request } from "express";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

@Injectable()
export class ClientThrottlerGuard extends ThrottlerGuard {
  // Server-side rendering calls arrive from loopback with no X-Forwarded-For; browsers always come through the
  // reverse proxy, which sets it. Without this, every user's page loads would share one rate-limit bucket.
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    return !req.headers["x-forwarded-for"] && LOOPBACK.has(req.socket.remoteAddress ?? "");
  }
}
