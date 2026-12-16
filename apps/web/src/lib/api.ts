import type { ApiErrorResponse } from "@gym/shared";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Options = { method?: Method; body?: unknown; signal?: AbortSignal };

const CSRF_COOKIE = process.env.NODE_ENV === "production" ? "__Host-gym_csrf" : "gym_csrf";
const NO_REFRESH = new Set(["/auth/login", "/auth/mfa/verify", "/auth/refresh", "/auth/logout", "/auth/csrf"]);

function readCookie(name: string): string | undefined {
  return document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

async function ensureCsrf(): Promise<string> {
  const existing = readCookie(CSRF_COOKIE);
  if (existing) return existing;
  await fetch("/api/auth/csrf", { credentials: "same-origin" });
  return readCookie(CSRF_COOKIE) ?? "";
}

async function send(path: string, init: Options): Promise<Response> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-CSRF-Token"] = await ensureCsrf();
  return fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: init.signal,
  });
}

let refreshing: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await send("/auth/refresh", { method: "POST" });
      if (res.status === 409) {
        await new Promise((r) => setTimeout(r, 300));
        return true;
      }
      return res.status === 204;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

async function toError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorResponse | null;
  return new ApiError(res.status, body?.message ?? "The server could not be reached. Check your connection.", body?.code, body?.requestId);
}

async function request(path: string, init: Options): Promise<Response> {
  let res = await send(path, init);

  if (res.status === 401 && !NO_REFRESH.has(path)) {
    const error = await toError(res.clone());
    if (error.code === "unauthenticated" && (await refreshSession())) res = await send(path, init);
  }
  if (res.status === 403) {
    const error = await toError(res.clone());
    if (error.code === "csrf") {
      await fetch("/api/auth/csrf", { credentials: "same-origin" });
      res = await send(path, init);
    }
  }

  if (!res.ok) throw await toError(res);
  return res;
}

export async function api<T>(path: string, init: Options = {}): Promise<T> {
  const res = await request(path, init);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function download(path: string): Promise<void> {
  const res = await request(path, {});
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "export.xlsx";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
