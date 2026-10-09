"use client";

import Link from "next/link";
import type { Route } from "next";
import { useAuth } from "@/components/providers/auth-provider";
import { useAnalyticsOverview } from "@/hooks/queries/use-admin";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface QuickLink {
  href: string;
  title: string;
  desc: string;
}

const LINKS: Record<string, QuickLink[]> = {
  CUSTOMER: [
    { href: "/shipments/new", title: "New shipment", desc: "Create and send a parcel." },
    { href: "/shipments", title: "My shipments", desc: "Track and manage your shipments." },
    { href: "/profile", title: "Company profile", desc: "Update your company details." },
  ],
  COURIER: [
    { href: "/assignments", title: "My assignments", desc: "View and update your deliveries." },
    { href: "/scan", title: "Scan QR", desc: "Resolve a parcel by its QR code." },
    { href: "/profile", title: "Profile", desc: "Set availability and vehicle info." },
  ],
  ADMIN: [
    { href: "/shipments", title: "Shipments", desc: "Oversee and assign all shipments." },
    { href: "/users", title: "Users", desc: "Manage accounts and status." },
    { href: "/customers", title: "Customers", desc: "Create and manage customers." },
    { href: "/couriers", title: "Couriers", desc: "Create and manage couriers." },
    { href: "/analytics", title: "Analytics", desc: "Delivery performance metrics." },
    { href: "/audit-logs", title: "Audit logs", desc: "Review system activity." },
  ],
};

export default function DashboardPage() {
  const { role, principal } = useAuth();

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <p className="text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
          Welcome back
        </p>
        <h1 className="text-3xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">
          Dashboard
        </h1>
      </div>

      {role === "ADMIN" ? <AdminOverview /> : null}

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          Quick actions
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(role ? LINKS[role] : []).map((link) => (
            <Link key={link.href} href={link.href as Route}>
              <Card className="h-full transition-shadow hover:shadow-md hover:shadow-indigo-950/5">
                <CardContent className="pt-6">
                  <p className="font-medium text-indigo-950 dark:text-slate-50">
                    {link.title}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {link.desc}
                  </p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      {principal ? (
        <p className="text-xs text-muted-foreground">
          Signed in as {role?.toLowerCase()}.
        </p>
      ) : null}
    </div>
  );
}

/** Admin-only snapshot of delivery metrics from the analytics overview. */
function AdminOverview() {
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
        Last 30 days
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
