import { AsyncLocalStorage } from "node:async_hooks";
import type { NextFunction, Request, Response } from "express";

export type RequestContext = {
  readonly requestId?: string;
  ip: string | null;
  userAgent: string | null;
  actorId?: string;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function requestContext(): RequestContext {
  return storage.getStore() ?? { ip: null, userAgent: null };
}

export function requestContextMiddleware(req: Request & { id?: unknown }, _res: Response, next: NextFunction) {
  const context: RequestContext = {
    get requestId() {
      return typeof req.id === "string" ? req.id : undefined;
    },
    ip: req.ip ?? null,
    userAgent: req.headers["user-agent"]?.slice(0, 300) ?? null,
  };
  storage.run(context, next);
}
