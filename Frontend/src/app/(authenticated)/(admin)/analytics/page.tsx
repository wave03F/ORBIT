"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { adminAnalyticsKeys } from "@/lib/api/query-keys";
import {
  analyticsQuerySchema,
  ANALYTICS_BUCKETS,
} from "@/lib/validation/admin.schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";

interface CourierMetric {
  courierId: string;
  firstName?: string;
  lastName?: string;
  [key: string]: unknown;
}

export default function AnalyticsPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [bucket, setBucket] = useState("day");
  const [rangeError, setRangeError] = useState<string | null>(null);

  // Validate the ≤366-day window client-side before querying.
  const parsed = analyticsQuerySchema.safeParse({
    from: from || undefined,
    to: to || undefined,
    bucket,
  });
  const filters = {
    from: from || undefined,
    to: to || undefined,
    bucket,
  };

  const overview = useQuery({
    queryKey: adminAnalyticsKeys.overview(filters),
    queryFn: () =>
      apiRequest<Record<string, unknown>>("/admin/analytics/overview", {
        method: "GET",
        query: { from: from || undefined, to: to || undefined },
      }),
    enabled: parsed.success,
  });

  const couriers = useQuery({
    queryKey: [...adminAnalyticsKeys.all, "couriers", filters],
    queryFn: () =>
      apiRequest<CourierMetric[]>("/admin/analytics/couriers", {
        method: "GET",
        query: { from: from || undefined, to: to || undefined },
      }),
    enabled: parsed.success,
  });

  const applyRange = () => {
    const check = analyticsQuerySchema.safeParse({
      from: from || undefined,
      to: to || undefined,
      bucket,
    });
    setRangeError(check.success ? null : check.error.issues[0]?.message ?? "Invalid range");
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="from">From</Label>
          <Input
            id="from"
            type="datetime-local"
            className="w-56"
            value={from}
            onChange={(e) => setFrom(e.target.value ? new Date(e.target.value).toISOString() : "")}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="to">To</Label>
          <Input
            id="to"
            type="datetime-local"
            className="w-56"
            value={to}
            onChange={(e) => setTo(e.target.value ? new Date(e.target.value).toISOString() : "")}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bucket">Bucket</Label>
          <select
            id="bucket"
            className="h-9 w-32 rounded-lg border border-input bg-transparent px-2.5 text-sm"
            value={bucket}
            onChange={(e) => setBucket(e.target.value)}
          >
            {ANALYTICS_BUCKETS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
        <Button variant="outline" onClick={applyRange}>
          Apply
        </Button>
      </div>
      {rangeError ? (
        <p role="alert" className="text-sm text-destructive">
          {rangeError}
        </p>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-lg font-medium">Overview</h2>
        {overview.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : overview.isError ? (
          <ErrorBanner error={overview.error} />
        ) : overview.data ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
            {Object.entries(overview.data)
              .filter(([, v]) => typeof v === "number" || typeof v === "string")
              .map(([k, v]) => (
                <div key={k} className="rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="text-lg font-semibold">{String(v)}</dd>
                </div>
              ))}
          </dl>
        ) : null}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">Per-courier metrics</h2>
        {couriers.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : couriers.isError ? (
          <ErrorBanner error={couriers.error} />
        ) : couriers.data && couriers.data.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  {Object.keys(couriers.data[0]).map((col) => (
                    <th key={col} className="px-3 py-2 font-medium">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {couriers.data.map((row, i) => (
                  <tr key={row.courierId ?? i} className="border-t">
                    {Object.values(row).map((val, j) => (
                      <td key={j} className="px-3 py-2">
                        {String(val)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-muted-foreground">No courier metrics in range.</p>
        )}
      </section>
    </div>
  );
}
