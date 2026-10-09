"use client";

import { useState } from "react";
import { useAdminAuditLogs, type AuditLogView } from "@/hooks/queries/use-admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format/shipment-format";

/**
 * ADMIN audit log (Requirement 10.1–10.7). Renders generic beforeState /
 * afterState as formatted JSON. Deliberately has NO IP address or user-agent
 * columns — those are not projected to the client.
 */
export default function AuditLogsPage() {
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [page, setPage] = useState(1);

  const query = useAdminAuditLogs({
    action: action || undefined,
    entityType: entityType || undefined,
    page,
    limit: 20,
  });
  const items = query.data?.data ?? [];
  const pagination = query.data?.pagination ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Audit logs</h1>

      <div className="flex flex-wrap gap-3">
        <Input
          aria-label="Filter by action"
          placeholder="Action"
          className="h-9 w-48"
          value={action}
          onChange={(e) => {
            setAction(e.target.value.trim());
            setPage(1);
          }}
        />
        <Input
          aria-label="Filter by entity type"
          placeholder="Entity type"
          className="h-9 w-48"
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value.trim());
            setPage(1);
          }}
        />
      </div>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorBanner error={query.error} title="Couldn't load audit logs" />
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">No audit entries match.</p>
      ) : (
        <>
          <ul className="space-y-3">
            {items.map((entry) => (
              <AuditEntry key={entry.id} entry={entry} />
            ))}
          </ul>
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

function AuditEntry({ entry }: { entry: AuditLogView }) {
  return (
    <li className="rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          {entry.action}{" "}
          <span className="text-muted-foreground">on {entry.entityType}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {formatDateTime(entry.createdAt)}
        </p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Actor: {entry.actorUserId ?? "system"}
        {entry.entityId ? ` · Entity: ${entry.entityId}` : ""}
        {entry.requestId ? ` · Request: ${entry.requestId}` : ""}
      </p>
      {entry.beforeState || entry.afterState ? (
        <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
          <StateBlock label="Before" state={entry.beforeState} />
          <StateBlock label="After" state={entry.afterState} />
        </div>
      ) : null}
    </li>
  );
}

function StateBlock({ label, state }: { label: string; state: unknown }) {
  if (state === null || state === undefined) return null;
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 text-xs">
        {JSON.stringify(state, null, 2)}
      </pre>
    </div>
  );
}
