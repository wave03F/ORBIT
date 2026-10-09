"use client";

import { useState } from "react";
import Link from "next/link";
import { useAdminUsers } from "@/hooks/queries/use-admin";
import { Badge } from "@/components/ui/badge";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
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

const ROLES = ["CUSTOMER", "COURIER", "ADMIN"] as const;

export default function AdminUsersPage() {
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const query = useAdminUsers({ role: role || undefined, page, limit: 20 });
  const items = query.data?.data ?? [];
  const pagination = query.data?.pagination ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
      <select
        aria-label="Filter by role"
        className="h-9 w-48 rounded-lg border border-input bg-transparent px-2.5 text-sm"
        value={role}
        onChange={(e) => {
          setRole(e.target.value);
          setPage(1);
        }}
      >
        <option value="">All roles</option>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorBanner error={query.error} title="Couldn't load users" />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <Link
                        href={`/users/${u.id}`}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {u.firstName} {u.lastName}
                      </Link>
                    </TableCell>
                    <TableCell>{u.email}</TableCell>
                    <TableCell>{u.role}</TableCell>
                    <TableCell>
                      <Badge variant={u.isActive ? "default" : "destructive"}>
                        {u.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                    <TableCell>{formatDateTime(u.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <DataCardList>
            {items.map((u) => (
              <DataCard key={u.id}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Link
                    href={`/users/${u.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {u.firstName} {u.lastName}
                  </Link>
                  <Badge variant={u.isActive ? "default" : "destructive"}>
                    {u.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <DataCardRow label="Email">{u.email}</DataCardRow>
                <DataCardRow label="Role">{u.role}</DataCardRow>
                <DataCardRow label="Created">
                  {formatDateTime(u.createdAt)}
                </DataCardRow>
              </DataCard>
            ))}
          </DataCardList>

          {pagination ? (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              onPage={setPage}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  total,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (p: number) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <p className="text-sm text-muted-foreground">
        Page {page} of {totalPages} · {total} total
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPage(Math.max(1, page - 1))}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
