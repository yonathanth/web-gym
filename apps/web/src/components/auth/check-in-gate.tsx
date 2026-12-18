"use client";

import { ScanLine } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useAppSettings } from "@/lib/app-settings";
import { useCan } from "@/lib/session";
import { Button } from "../ui/button";
import { EmptyState, Skeleton } from "../ui";

export function CheckInGate({ children }: { children: ReactNode }) {
  const settings = useAppSettings();
  const can = useCan();
  if (!settings.data) return <Skeleton className="h-72 rounded-2xl" />;
  if (!settings.data.features.checkIn) {
    return (
      <EmptyState
        icon={<ScanLine />}
        title="Check-in is turned off"
        body={can("settings.manage") ? "Turn it on in Settings, Features if the gym starts checking people in at the door." : "Ask an owner or admin if you need it."}
        action={
          can("settings.manage") ? (
            <Link href="/settings/features">
              <Button variant="ghost">Open settings</Button>
            </Link>
          ) : undefined
        }
      />
    );
  }
  return <>{children}</>;
}
