import "server-only";
import { cache } from "react";
import { DEFAULT_BUSINESS_SETTINGS, DEFAULT_THEME_COLOR, type HealthResponse, type PublicSettingsResponse } from "@gym/shared";

const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000";

async function get<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}/api${path}`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const getPublicSettings = cache(async (): Promise<PublicSettingsResponse> => {
  return (await get<PublicSettingsResponse>("/settings/public")) ?? { businessName: DEFAULT_BUSINESS_SETTINGS.name, themeColor: DEFAULT_THEME_COLOR };
});

export function getHealth(): Promise<HealthResponse | null> {
  return get<HealthResponse>("/health");
}
