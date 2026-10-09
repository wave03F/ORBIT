/**
 * TanStack Query key factories (design.md §6.3). One factory per resource,
 * following the hierarchical-array convention so partial invalidation is
 * precise (e.g. invalidate all shipment lists without touching a detail).
 * These keys are a first-class contract: the realtime invalidation map
 * (§6.5) and every query/mutation hook reference them, never ad-hoc arrays.
 */

export type QueryFilters = Record<string, unknown> | undefined;

export const shipmentKeys = {
  all: ["shipments"] as const,
  list: (filters?: QueryFilters) =>
    [...shipmentKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...shipmentKeys.all, "detail", id] as const,
  tracking: (id: string) => [...shipmentKeys.all, "tracking", id] as const,
  events: (id: string, filters?: QueryFilters) =>
    [...shipmentKeys.all, "events", id, filters ?? {}] as const,
  assignments: (id: string) =>
    [...shipmentKeys.all, "assignments", id] as const,
  location: (id: string) => [...shipmentKeys.all, "location", id] as const,
};

export const userKeys = {
  all: ["users"] as const,
  list: (filters?: QueryFilters) => [...userKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...userKeys.all, "detail", id] as const,
  me: () => [...userKeys.all, "me"] as const,
};

export const customerKeys = {
  all: ["customers"] as const,
  list: (filters?: QueryFilters) =>
    [...customerKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...customerKeys.all, "detail", id] as const,
  me: () => [...customerKeys.all, "me"] as const,
};

export const courierKeys = {
  all: ["couriers"] as const,
  list: (filters?: QueryFilters) =>
    [...courierKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...courierKeys.all, "detail", id] as const,
  me: () => [...courierKeys.all, "me"] as const,
};

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (filters?: QueryFilters) =>
    [...notificationKeys.all, "list", filters ?? {}] as const,
  unreadCount: () => [...notificationKeys.all, "unread-count"] as const,
};

export const adminAnalyticsKeys = {
  all: ["admin", "analytics"] as const,
  overview: (filters?: QueryFilters) =>
    [...adminAnalyticsKeys.all, "overview", filters ?? {}] as const,
};

export const adminAuditKeys = {
  all: ["admin", "audit"] as const,
  list: (filters?: QueryFilters) =>
    [...adminAuditKeys.all, "list", filters ?? {}] as const,
};
