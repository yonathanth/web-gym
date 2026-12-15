import "server-only";
import { DEFAULT_THEME_COLOR, type HealthResponse, type PublicSettingsResponse } from "@gym/shared";

const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000";

async function get<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}/api${path}`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getPublicSettings(): Promise<PublicSettingsResponse> {
  return (await get<PublicSettingsResponse>("/settings/public")) ?? { businessName: "Web Gym", themeColor: DEFAULT_THEME_COLOR };
}

export function getHealth(): Promise<HealthResponse | null> {
  return get<HealthResponse>("/health");
}
