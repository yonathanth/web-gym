import { Activity, Database, Server } from "lucide-react";
import { Badge, Card, CardHeader, IconTile, PageHeader } from "@/components/ui";
import { getHealth, getPublicSettings } from "@/lib/server-api";

export default async function DashboardPage() {
  const [health, settings] = await Promise.all([getHealth(), getPublicSettings()]);
  const apiUp = health !== null;
  const dbUp = health?.database === "up";

  const checks = [
    { label: "API server", icon: <Server />, ok: apiUp, detail: apiUp ? "Responding" : "Not reachable" },
    { label: "Database", icon: <Database />, ok: dbUp, detail: dbUp ? "Connected" : "Unavailable" },
  ];

  return (
    <>
      <PageHeader eyebrow={settings.businessName} title="Dashboard" subtitle="Sales, memberships and finance at a glance." />

      <div className="grid gap-4 md:grid-cols-2">
        {checks.map((c) => (
          <Card key={c.label} className="flex items-center gap-4">
            <IconTile tone={c.ok ? "brand" : "danger"}>{c.icon}</IconTile>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-hint">{c.label}</p>
              <p className="text-[15px] font-semibold">{c.detail}</p>
            </div>
            <Badge tone={c.ok ? "success" : "danger"} dot>
              {c.ok ? "Online" : "Offline"}
            </Badge>
          </Card>
        ))}
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Activity"
          description="Sales, check-ins and cash will appear here once those modules are live."
          aside={<IconTile tone="neutral" size="sm"><Activity /></IconTile>}
        />
        <p className="text-sm text-hint">
          Last checked {health ? new Date(health.time).toLocaleTimeString("en-GB") : "just now"}.
        </p>
      </Card>
    </>
  );
}
