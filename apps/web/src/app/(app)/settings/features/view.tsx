"use client";

import type { FeatureSettings } from "@gym/shared";
import { useState } from "react";
import { Alert, Button, Card, CardHeader, Skeleton } from "@/components/ui";
import { Toggle } from "@/components/ui/field";
import type { ApiError } from "@/lib/api";
import { useSaveSettings, useSettings } from "../use-settings";

export function FeatureSettingsView() {
  const settings = useSettings();
  if (!settings.data) return <Skeleton className="h-48 rounded-2xl" />;
  return <FeatureForm initial={settings.data.features} />;
}

function FeatureForm({ initial }: { initial: FeatureSettings }) {
  const [checkIn, setCheckIn] = useState(initial.checkIn);
  const save = useSaveSettings("features");
  return (
    <Card className="max-w-2xl">
      <CardHeader title="Features" />
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ checkIn });
        }}
      >
        {save.error && <Alert tone="danger">{(save.error as ApiError).message}</Alert>}
        <Toggle
          checked={checkIn}
          onChange={setCheckIn}
          label="Check-in at the door"
          description="Scan member cards and day pass codes at entry. When off, the check-in page, its report, visit history and pass codes on receipts are hidden, and the server refuses check-ins. Past check-ins are kept."
        />
        <div>
          <Button type="submit" loading={save.isPending} disabled={checkIn === initial.checkIn}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}
