import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { ThrottlerException } from "@nestjs/throttler";
import type { Request, Response } from "express";
import type { ApiErrorResponse } from "@gym/shared";

type HttpBody = { message?: unknown; code?: unknown };

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("Exceptions");

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string }>();
    const res = ctx.getResponse<Response>();
    const requestId = typeof req.id === "string" ? req.id : undefined;

    if (exception instanceof ThrottlerException) {
      res.status(HttpStatus.TOO_MANY_REQUESTS).json(this.body(HttpStatus.TOO_MANY_REQUESTS, "Too many requests. Wait a minute and try again.", "rate_limited", requestId));
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      const body: HttpBody = typeof raw === "string" ? { message: raw } : (raw as HttpBody);
      const message = Array.isArray(body.message) ? body.message.join("; ") : String(body.message ?? exception.message);
      const code = typeof body.code === "string" ? body.code : undefined;
      res.status(status).json(this.body(status, message, code, requestId));
      return;
    }

    this.logger.error({ err: exception, requestId }, "Unhandled exception");
    res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json(this.body(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong. Try again or contact an administrator.", "internal", requestId));
  }

  private body(statusCode: number, message: string, code: string | undefined, requestId?: string): ApiErrorResponse {
    const error = HttpStatus[statusCode]?.toString().replace(/_/g, " ").toLowerCase() ?? "error";
    return { statusCode, error, message, code, requestId };
  }
}
