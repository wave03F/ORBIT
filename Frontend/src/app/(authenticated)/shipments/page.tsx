"use client";

import { useState } from "react";
import Link from "next/link";
import { useShipmentList } from "@/hooks/queries/use-shipments";
import { useAuth } from "@/components/providers/auth-provider";
import {
  SHIPMENT_STATUSES,
  SERVICE_LEVELS,
} from "@/lib/validation/shipment.schema";
import { StatusBadge } from "@/components/shipments/status-badge";
import { statusLabel, formatDateTime } from "@/lib/format/shipment-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

/**
 * Shared shipment list (design.md §4). Lives under `(authenticated)` so the
 * single `/shipments` URL serves customer and admin from one page. ADMIN sees
 * the additional customerId/courierId filters (Requirement 9.1); CUSTOMER
 * sees the "New shipment" action. COURIER uses /assignments instead.
 */
export default function ShipmentsListPage() {
  const { role } = useAuth();
  const isAdmin = role === "ADMIN";
  const t = useT();
  const [status, setStatus] = useState("");
  const [serviceLevel, setServiceLevel] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [courierId, setCourierId] = useState("");
  const [page, setPage] = useState(1);

  const query = useShipmentList({
    status: status || undefined,
    serviceLevel: serviceLevel || undefined,
    customerId: isAdmin && customerId ? customerId : undefined,
    courierId: isAdmin && courierId ? courierId : undefined,
    sortBy: "createdAt",
    sortOrder: "desc",
    page,
    limit: 20,
  });

  const items = query.data?.data ?? [];
  const pagination = query.data?.pagination ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.shipments")}</h1>
        {role === "CUSTOMER" ? (
          <Button asChild>
            <Link href="/shipments/new">{t("ship.newShipment")}</Link>
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-3">
        <select
          aria-label={t("filter.byStatus")}
          className="h-9 rounded-lg border border-input bg-transparent px-2.5 text-sm"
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
        <select
          aria-label={t("filter.byServiceLevel")}
          className="h-9 rounded-lg border border-input bg-transparent px-2.5 text-sm"
          value={serviceLevel}
          onChange={(e) => {
            setServiceLevel(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{t("ship.allServices")}</option>
          {SERVICE_LEVELS.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        {isAdmin ? (
          <>
            <Input
              aria-label={t("filter.byCustomerId")}
              placeholder="Customer ID"
              className="h-9 w-56"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value.trim());
                setPage(1);
              }}
            />
            <Input
              aria-label={t("filter.byCourierId")}
              placeholder="Courier ID"
              className="h-9 w-56"
              value={courierId}
              onChange={(e) => {
                setCourierId(e.target.value.trim());
                setPage(1);
              }}
            />
          </>
        ) : null}
      </div>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorBanner error={query.error} title={t("err.loadShipments")} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t("empty.noShipments")}
          description={
            role === "CUSTOMER"
              ? t("empty.noShipmentsCustomer")
              : "No shipments match these filters."
          }
          actionHref={role === "CUSTOMER" ? "/shipments/new" : undefined}
          actionLabel={role === "CUSTOMER" ? t("ship.newShipment") : undefined}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("ship.tracking")}</TableHead>
                  <TableHead>{t("ship.status")}</TableHead>
                  <TableHead>{t("ship.service")}</TableHead>
                  <TableHead>{t("ship.destination")}</TableHead>
                  <TableHead>{t("ship.created")}</TableHead>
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
                    <TableCell>{s.serviceLevel.replace(/_/g, " ")}</TableCell>
                    <TableCell>
                      {s.delivery.city}, {s.delivery.countryCode}
                    </TableCell>
                    <TableCell>{formatDateTime(s.createdAt)}</TableCell>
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
                <DataCardRow label={t("ship.service")}>
                  {s.serviceLevel.replace(/_/g, " ")}
                </DataCardRow>
                <DataCardRow label={t("ship.destination")}>
                  {s.delivery.city}, {s.delivery.countryCode}
                </DataCardRow>
                <DataCardRow label={t("ship.created")}>
                  {formatDateTime(s.createdAt)}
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
