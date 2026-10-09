"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { apiRequestWithMeta, apiRequest, type WithMeta } from "@/lib/api/client";
import {
  userKeys,
  customerKeys,
  courierKeys,
  adminAnalyticsKeys,
  adminAuditKeys,
} from "@/lib/api/query-keys";
import type { Role, UserView } from "@/lib/auth/types";
import type { CourierView } from "@/hooks/queries/use-courier";

export interface CustomerView {
  id: string;
  user: UserView;
  companyName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogView {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  requestId: string | null;
  beforeState: unknown;
  afterState: unknown;
  createdAt: string;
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

export function useAdminUsers(filters: Filters) {
  return useQuery<WithMeta<UserView[]>>({
    queryKey: userKeys.list(filters),
    queryFn: () =>
      apiRequestWithMeta<UserView[]>("/admin/users", {
        method: "GET",
        query: clean(filters),
      }),
    placeholderData: keepPreviousData,
  });
}

export function useAdminUser(userId: string) {
  return useQuery({
    queryKey: userKeys.detail(userId),
    queryFn: () =>
      apiRequest<UserView>(`/admin/users/${userId}`, { method: "GET" }),
    enabled: Boolean(userId),
  });
}

export function useAdminCustomers(filters: Filters) {
  return useQuery<WithMeta<CustomerView[]>>({
    queryKey: customerKeys.list(filters),
    queryFn: () =>
      apiRequestWithMeta<CustomerView[]>("/customers", {
        method: "GET",
        query: clean(filters),
      }),
    placeholderData: keepPreviousData,
  });
}

export function useAdminCustomer(customerId: string) {
  return useQuery({
    queryKey: customerKeys.detail(customerId),
    queryFn: () =>
      apiRequest<CustomerView>(`/customers/${customerId}`, { method: "GET" }),
    enabled: Boolean(customerId),
  });
}

export function useAdminCouriers(filters: Filters) {
  return useQuery<WithMeta<CourierView[]>>({
    queryKey: courierKeys.list(filters),
    queryFn: () =>
      apiRequestWithMeta<CourierView[]>("/couriers", {
        method: "GET",
        query: clean(filters),
      }),
    placeholderData: keepPreviousData,
  });
}

export function useAdminCourier(courierId: string) {
  return useQuery({
    queryKey: courierKeys.detail(courierId),
    queryFn: () =>
      apiRequest<CourierView>(`/couriers/${courierId}`, { method: "GET" }),
    enabled: Boolean(courierId),
  });
}

export function useAdminAuditLogs(filters: Filters) {
  return useQuery<WithMeta<AuditLogView[]>>({
    queryKey: adminAuditKeys.list(filters),
    queryFn: () =>
      apiRequestWithMeta<AuditLogView[]>("/admin/audit-logs", {
        method: "GET",
        query: clean(filters),
      }),
    placeholderData: keepPreviousData,
  });
}

export interface AnalyticsOverview {
  [key: string]: unknown;
}

export function useAnalyticsOverview(filters: Filters) {
  return useQuery({
    queryKey: adminAnalyticsKeys.overview(filters),
    queryFn: () =>
      apiRequest<AnalyticsOverview>("/admin/analytics/overview", {
        method: "GET",
        query: clean(filters),
      }),
  });
}

export type { Role };
