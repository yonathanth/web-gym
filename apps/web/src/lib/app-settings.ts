"use client";

import { useQuery } from "@tanstack/react-query";
import { DEFAULT_MONEY_SETTINGS, PASSWORD_MIN_LENGTH, type AppSettings } from "@gym/shared";
import { api } from "./api";

export const APP_SETTINGS_KEY = ["settings", "app"] as const;

export function useAppSettings() {
  return useQuery({ queryKey: APP_SETTINGS_KEY, queryFn: () => api<AppSettings>("/settings/app"), staleTime: 60_000 });
}

export function usePasswordMinLength() {
  return useAppSettings().data?.passwordMinLength ?? PASSWORD_MIN_LENGTH;
}

export function useCheckInEnabled() {
  return useAppSettings().data?.features.checkIn ?? false;
}

export function useDefaultVatBp() {
  return useAppSettings().data?.defaultVatBp ?? DEFAULT_MONEY_SETTINGS.defaultVatBp;
}
