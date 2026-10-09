"use client";

import Link from "next/link";
import type { Route } from "next";
import { useAuth } from "@/components/providers/auth-provider";
import { useAnalyticsOverview } from "@/hooks/queries/use-admin";
import { useT } from "@/components/providers/i18n-provider";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type TKey = Parameters<ReturnType<typeof useT>>[0];
interface QuickLink {
  href: string;
  titleKey: TKey;
  descKey: TKey;
}

const LINKS: Record<string, QuickLink[]> = {
  CUSTOMER: [
    { href: "/shipments/new", titleKey: "dash.ql.newShipment", descKey: "dash.ql.newShipmentDesc" },
    { href: "/shipments", titleKey: "dash.ql.myShipments", descKey: "dash.ql.myShipmentsDesc" },
    { href: "/profile", titleKey: "nav.companyProfile", descKey: "dash.ql.companyProfileDesc" },
  ],
  COURIER: [
    { href: "/assignments", titleKey: "dash.ql.myAssignments", descKey: "dash.ql.myAssignmentsDesc" },
    { href: "/scan", titleKey: "nav.scan", descKey: "dash.ql.scanDesc" },
    { href: "/profile", titleKey: "nav.profile", descKey: "dash.ql.profileDesc" },
  ],
  ADMIN: [
    { href: "/shipments", titleKey: "nav.shipments", descKey: "dash.ql.shipmentsDesc" },
    { href: "/users", titleKey: "nav.users", descKey: "dash.ql.usersDesc" },
    { href: "/customers", titleKey: "nav.customers", descKey: "dash.ql.customersDesc" },
    { href: "/couriers", titleKey: "nav.couriers", descKey: "dash.ql.couriersDesc" },
    { href: "/analytics", titleKey: "nav.analytics", descKey: "dash.ql.analyticsDesc" },
    { href: "/audit-logs", titleKey: "nav.auditLogs", descKey: "dash.ql.auditDesc" },
  ],
};

export default function DashboardPage() {
  const { role } = useAuth();
  const t = useT();

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <p className="text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
          {t("dash.welcome")}
        </p>
        <h1 className="text-3xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">
          {t("dash.title")}
        </h1>
      </div>

      {role === "ADMIN" ? <AdminOverview /> : null}

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          {t("dash.quickActions")}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(role ? LINKS[role] : []).map((link) => (
            <Link key={link.href} href={link.href as Route}>
              <Card className="h-full transition-shadow hover:shadow-md hover:shadow-indigo-950/5">
                <CardContent className="pt-6">
                  <p className="font-medium text-indigo-950 dark:text-slate-50">
                    {t(link.titleKey)}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t(link.descKey)}
                  </p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Admin-only snapshot of delivery metrics from the analytics overview. */
function AdminOverview() {
  const t = useT();
  const overview = useAnalyticsOverview({});

  if (overview.isLoading) {
    return <Skeleton className="h-28 w-full" />;
  }
  if (overview.isError || !overview.data) return null;

  const entries = Object.entries(overview.data).filter(
    ([, v]) => typeof v === "number" || typeof v === "string",
  );
  if (entries.length === 0) return null;

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground">
        {t("dash.last30")}
      </h2>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {entries.slice(0, 8).map(([key, value]) => (
          <div
            key={key}
            className="rounded-xl border bg-white/60 p-4 ring-1 ring-foreground/10 dark:bg-slate-900/40"
          >
            <dt className="text-xs text-muted-foreground">
              {key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}
            </dt>
            <dd className="mt-1 text-2xl font-semibold text-indigo-700 dark:text-indigo-300">
              {String(value)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
