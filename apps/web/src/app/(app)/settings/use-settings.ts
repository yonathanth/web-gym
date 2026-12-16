"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AllSettings, SettingsSection } from "@gym/shared";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { APP_SETTINGS_KEY } from "@/lib/app-settings";

export const SETTINGS_KEY = ["settings", "all"] as const;

export function useSettings() {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: () => api<AllSettings>("/settings") });
}

export function useSaveSettings<S extends SettingsSection>(section: S, { refresh = false } = {}) {
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: unknown) => api<AllSettings>(`/settings/${section}`, { method: "PUT", body }),
    onSuccess: (all) => {
      client.setQueryData(SETTINGS_KEY, all);
      void client.invalidateQueries({ queryKey: APP_SETTINGS_KEY });
      if (refresh) router.refresh();
      toast("Settings saved");
    },
  });
}
