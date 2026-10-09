"use client";

import { useState } from "react";
import Link from "next/link";
import { useAdminCouriers } from "@/hooks/queries/use-admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/feedback/error-banner";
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

export default function AdminCouriersPage() {
  const [page, setPage] = useState(1);
  const query = useAdminCouriers({ page, limit: 20 });
  const items = query.data?.data ?? [];
  const pagination = query.data?.pagination ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Couriers</h1>
        <Button asChild>
          <Link href="/couriers/new">New courier</Link>
        </Button>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorBanner error={query.error} title="Couldn't load couriers" />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Employee code</TableHead>
                  <TableHead>Vehicle</TableHead>
                  <TableHead>Available</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Link
                        href={`/couriers/${c.id}`}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {c.user.firstName} {c.user.lastName}
                      </Link>
                    </TableCell>
                    <TableCell>{c.employeeCode}</TableCell>
                    <TableCell>{c.vehicleType}</TableCell>
                    <TableCell>
                      <Badge variant={c.isAvailable ? "default" : "secondary"}>
                        {c.isAvailable ? "Available" : "Offline"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <DataCardList>
            {items.map((c) => (
              <DataCard key={c.id}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Link
                    href={`/couriers/${c.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {c.user.firstName} {c.user.lastName}
                  </Link>
                  <Badge variant={c.isAvailable ? "default" : "secondary"}>
                    {c.isAvailable ? "Available" : "Offline"}
                  </Badge>
                </div>
                <DataCardRow label="Employee code">
                  {c.employeeCode}
                </DataCardRow>
                <DataCardRow label="Vehicle">{c.vehicleType}</DataCardRow>
              </DataCard>
            ))}
          </DataCardList>

          {pagination ? (
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                Page {pagination.page} of {pagination.totalPages} ·{" "}
                {pagination.total} total
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
