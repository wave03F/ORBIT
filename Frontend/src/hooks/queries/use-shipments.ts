"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { apiRequest, apiRequestWithMeta, type WithMeta } from "@/lib/api/client";
import { shipmentKeys, type QueryFilters } from "@/lib/api/query-keys";
import type {
  ShipmentDetailView,
  ShipmentSummaryView,
  TrackingTimelineView,
} from "@/lib/shipments/types";

export function useShipmentList(
  filters: Record<string, string | number | undefined>,
) {
  return useQuery<WithMeta<ShipmentSummaryView[]>>({
    queryKey: shipmentKeys.list(filters as QueryFilters),
    queryFn: () =>
      apiRequestWithMeta<ShipmentSummaryView[]>("/shipments", {
        method: "GET",
        query: filters,
      }),
    placeholderData: keepPreviousData,
  });
}

/**
 * The COURIER's own assignments (design.md §4, Requirement 7.1.22). Hits the
 * dedicated `GET /couriers/me/assignments` endpoint — not `/shipments` — so
 * the list reflects the courier's assignment scope exactly. Returns the same
 * ShipmentSummaryView[] + pagination shape as the shipment list.
 */
export function useCourierAssignments(
  filters: Record<string, string | number | undefined>,
) {
  return useQuery<WithMeta<ShipmentSummaryView[]>>({
    queryKey: ["courier-assignments", "list", filters],
    queryFn: () =>
      apiRequestWithMeta<ShipmentSummaryView[]>("/couriers/me/assignments", {
        method: "GET",
        query: filters,
      }),
    placeholderData: keepPreviousData,
  });
}

export function useShipmentDetail(id: string) {
  return useQuery({
    queryKey: shipmentKeys.detail(id),
    queryFn: () =>
      apiRequest<ShipmentDetailView>(`/shipments/${id}`, { method: "GET" }),
    enabled: Boolean(id),
  });
}

export function useShipmentTimeline(id: string) {
  return useQuery({
    queryKey: shipmentKeys.tracking(id),
    queryFn: () =>
      apiRequest<TrackingTimelineView>(`/shipments/${id}/tracking`, {
        method: "GET",
      }),
    enabled: Boolean(id),
  });
}
