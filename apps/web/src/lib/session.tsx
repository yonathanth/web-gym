"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Me, Permission } from "@gym/shared";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, type ReactNode } from "react";
import { api, ApiError } from "./api";

export const ME_KEY = ["auth", "me"] as const;

export function useMeQuery() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: () => api<Me>("/auth/me"),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
  });
}

const SessionContext = createContext<Me | null>(null);

export function SessionProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <SessionContext.Provider value={me}>{children}</SessionContext.Provider>;
}

export function useMe(): Me {
  const me = useContext(SessionContext);
  if (!me) throw new Error("useMe must be used inside SessionProvider");
  return me;
}

export function useCan() {
  const me = useMe();
  return useCallback(
    (permission: Permission | readonly Permission[], mode: "all" | "any" = "all") => {
      const list = typeof permission === "string" ? [permission] : permission;
      return mode === "all" ? list.every((p) => me.permissions.includes(p)) : list.some((p) => me.permissions.includes(p));
    },
    [me],
  );
}

export function useSignOut() {
  const router = useRouter();
  const client = useQueryClient();
  return useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    client.clear();
    router.replace("/login");
  }, [client, router]);
}
