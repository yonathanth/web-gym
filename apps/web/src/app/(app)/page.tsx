import { PermissionGate } from "@/components/auth/permission-gate";
import { Badge, PageHeader } from "@/components/ui";
import { getHealth, getPublicSettings } from "@/lib/server-api";
import { DashboardView } from "./dashboard-view";

export default async function DashboardPage() {
  const [health, settings] = await Promise.all([getHealth(), getPublicSettings()]);
  const ok = health?.database === "up";

  return (
    <>
      <PageHeader
        eyebrow={settings.businessName}
        title="Dashboard"
        subtitle="Today at a glance."
        actions={
          <Badge tone={ok ? "success" : "danger"} dot>
            {ok ? "System online" : health ? "Database unavailable" : "Server not reachable"}
          </Badge>
        }
      />
      <PermissionGate anyOf={["dashboard.view"]}>
        <DashboardView />
      </PermissionGate>
    </>
  );
}
