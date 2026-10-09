"use client";

import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { apiRequest, apiRequestWithMeta, type WithMeta } from "@/lib/api/client";
import { notificationKeys } from "@/lib/api/query-keys";

export const NOTIFICATION_TYPES = [
  "SHIPMENT_STATUS",
  "COURIER_ASSIGNMENT",
  "DELIVERY_EXCEPTION",
  "SYSTEM",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationView {
  id: string;
  type: string;
  title: string;
  body: string;
  shipmentId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCount {
  count: number;
}

type Filters = Record<string, string | number | boolean | undefined>;

function clean(filters: Filters): Record<string, string | number | undefined> {
  const out: Record<string, string | number | undefined> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (v === undefined || v === "") continue;
    out[k] = typeof v === "boolean" ? String(v) : v;
  }
  return out;
}

export function useNotifications(filters: Filters) {
  return useQuery<WithMeta<NotificationView[]>>({
    queryKey: notificationKeys.list(filters),
    queryFn: () =>
      apiRequestWithMeta<NotificationView[]>("/notifications", {
        method: "GET",
        query: clean(filters),
      }),
    placeholderData: keepPreviousData,
  });
}

export function useUnreadCount() {
  return useQuery({
    queryKey: notificationKeys.unreadCount(),
    queryFn: () =>
      apiRequest<UnreadCount>("/notifications/unread-count", { method: "GET" }),
    staleTime: 30_000,
  });
}

/** Optimistic single mark-read with revert-on-failure. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<NotificationView>(`/notifications/${id}/read`, {
        method: "PATCH",
        body: {},
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

/** Mark all read with revert-on-failure. */
export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest("/notifications/read-all", { method: "PATCH", body: {} }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}
