"use client";

import { useState } from "react";
import Link from "next/link";
import { useAdminCustomers } from "@/hooks/queries/use-admin";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format/shipment-format";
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

export default function AdminCustomersPage() {
  const [page, setPage] = useState(1);
  const t = useT();
  const query = useAdminCustomers({ page, limit: 20 });
  const items = query.data?.data ?? [];
  const pagination = query.data?.pagination ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.customers")}</h1>
        <Button asChild>
          <Link href="/customers/new">{t("adm.newCustomer")}</Link>
        </Button>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorBanner error={query.error} title={t("err.loadCustomers")} />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("adm.name")}</TableHead>
                  <TableHead>{t("adm.company")}</TableHead>
                  <TableHead>{t("adm.email")}</TableHead>
                  <TableHead>{t("adm.created")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Link
                        href={`/customers/${c.id}`}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {c.user.firstName} {c.user.lastName}
                      </Link>
                    </TableCell>
                    <TableCell>{c.companyName ?? "—"}</TableCell>
                    <TableCell>{c.user.email}</TableCell>
                    <TableCell>{formatDateTime(c.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <DataCardList>
            {items.map((c) => (
              <DataCard key={c.id}>
                <Link
                  href={`/customers/${c.id}`}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  {c.user.firstName} {c.user.lastName}
                </Link>
                <div className="mt-2">
                  <DataCardRow label={t("adm.company")}>
                    {c.companyName ?? "—"}
                  </DataCardRow>
                  <DataCardRow label={t("adm.email")}>{c.user.email}</DataCardRow>
                  <DataCardRow label={t("adm.created")}>
                    {formatDateTime(c.createdAt)}
                  </DataCardRow>
                </div>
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
