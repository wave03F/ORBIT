"use client";

import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { courierKeys } from "@/lib/api/query-keys";
import type { VehicleType } from "@/lib/validation/courier.schema";

export interface CourierView {
  id: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    phone: string;
    isActive: boolean;
  };
  employeeCode: string;
  vehicleType: VehicleType;
  vehiclePlate: string | null;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export function useCourierMe(enabled = true) {
  return useQuery({
    queryKey: courierKeys.me(),
    queryFn: () => apiRequest<CourierView>("/couriers/me", { method: "GET" }),
    enabled,
  });
}
