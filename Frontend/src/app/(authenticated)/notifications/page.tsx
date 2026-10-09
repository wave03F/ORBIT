"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import {
  useNotifications,
  useMarkRead,
  useMarkAllRead,
  NOTIFICATION_TYPES,
  type NotificationView,
} from "@/hooks/queries/use-notifications";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { EmptyState } from "@/components/feedback/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format/shipment-format";
import { useT } from "@/components/providers/i18n-provider";

export default function NotificationsPage() {
  const [unread, setUnread] = useState(false);
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const t = useT();

  const query = useNotifications({
    unread: unread ? true : undefined,
    type: type || undefined,
    page,
    limit: 20,
  });
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  const items = query.data?.data ?? [];
  const pagination = query.data?.pagination ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">{t("notif.title")}</h1>
        <Button
          variant="outline"
          size="sm"
          onClick={() => markAllRead.mutate()}
          disabled={markAllRead.isPending}
        >
          {t("notif.markAllRead")}
        </Button>
      </div>

      <div className="flex flex-wrap gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={unread}
            onChange={(e) => {
              setUnread(e.target.checked);
              setPage(1);
            }}
          />
          {t("notif.unreadOnly")}
        </label>
        <select
          aria-label={t("filter.byType")}
          className="h-9 rounded-lg border border-input bg-transparent px-2.5 text-sm"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{t("notif.allTypes")}</option>
          {NOTIFICATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {t.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorBanner error={query.error} title={t("err.loadNotifications")} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell className="size-7" aria-hidden />}
          title={t("empty.caughtUp")}
          description={t("empty.noNotifications")}
        />
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((n) => (
              <NotificationItem
                key={n.id}
                notification={n}
                onMarkRead={() => markRead.mutate(n.id)}
                marking={markRead.isPending}
              />
            ))}
          </ul>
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

function NotificationItem({
  notification,
  onMarkRead,
  marking,
}: {
  notification: NotificationView;
  onMarkRead: () => void;
  marking: boolean;
}) {
  const unread = notification.readAt === null;
  const t = useT();
  return (
    <li
      className={`rounded-lg border p-4 ${unread ? "border-primary/40 bg-primary/5" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <p className="font-medium">{notification.title}</p>
            {unread ? <Badge variant="default">{t("notif.new")}</Badge> : null}
          </div>
          <p className="text-sm text-muted-foreground">{notification.body}</p>
          <p className="text-xs text-muted-foreground">
            {notification.type.replace(/_/g, " ")} ·{" "}
            {formatDateTime(notification.createdAt)}
            {notification.shipmentId ? (
              <>
                {" · "}
                <Link
                  href={`/shipments/${notification.shipmentId}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {t("notif.viewShipment")}
                </Link>
              </>
            ) : null}
          </p>
        </div>
        {unread ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onMarkRead}
            disabled={marking}
          >
            {t("notif.markRead")}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
