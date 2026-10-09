"use client";

import { useState } from "react";
import Link from "next/link";
import { useCourierAssignments } from "@/hooks/queries/use-shipments";
import { SHIPMENT_STATUSES } from "@/lib/validation/shipment.schema";
import { StatusBadge } from "@/components/shipments/status-badge";
import { statusLabel, formatDateTime } from "@/lib/format/shipment-format";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { EmptyState } from "@/components/feedback/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DataCard,
  DataCardList,
  DataCardRow,
} from "@/components/tables/data-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useT } from "@/components/providers/i18n-provider";

export default function CourierAssignmentsPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const t = useT();

  const query = useCourierAssignments({
    status: status || undefined,
    sortBy: "updatedAt",
    sortOrder: "desc",
    page,
    limit: 20,
  });

  const pagination = query.data?.pagination ?? null;
  const items = query.data?.data ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("nav.assignments")}</h1>

      <select
        aria-label={t("filter.byStatus")}
        className="h-9 w-56 rounded-lg border border-input bg-transparent px-2.5 text-sm"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value);
          setPage(1);
        }}
      >
        <option value="">{t("ship.allStatuses")}</option>
        {SHIPMENT_STATUSES.map((s) => (
          <option key={s} value={s}>
            {statusLabel(s)}
          </option>
        ))}
      </select>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorBanner error={query.error} title={t("err.loadAssignments")} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t("empty.noAssignments")}
          description={t("empty.noAssignmentsDesc")}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("ship.tracking")}</TableHead>
                  <TableHead>{t("ship.status")}</TableHead>
                  <TableHead>{t("ship.destination")}</TableHead>
                  <TableHead>{t("ship.lastUpdated")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link
                        href={`/shipments/${s.id}`}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {s.trackingNumber}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={s.status} />
                    </TableCell>
                    <TableCell>
                      {s.delivery.city}, {s.delivery.countryCode}
                    </TableCell>
                    <TableCell>{formatDateTime(s.updatedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <DataCardList>
            {items.map((s) => (
              <DataCard key={s.id}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Link
                    href={`/shipments/${s.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {s.trackingNumber}
                  </Link>
                  <StatusBadge status={s.status} />
                </div>
                <DataCardRow label={t("ship.destination")}>
                  {s.delivery.city}, {s.delivery.countryCode}
                </DataCardRow>
                <DataCardRow label={t("ship.lastUpdated")}>
                  {formatDateTime(s.updatedAt)}
                </DataCardRow>
              </DataCard>
            ))}
          </DataCardList>

          {pagination ? (
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                {t("page.page")} {pagination.page} {t("page.of")} {pagination.totalPages} ·{" "}
                {pagination.total} {t("page.total")}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t("page.previous")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t("page.next")}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
