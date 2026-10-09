import type { ServiceLevel, ShipmentStatus } from "@/lib/validation/shipment.schema";

/**
 * Shipment response projections mirrored from
 * src/shipments/views/shipment-views.ts (the OpenAPI DTOs are
 * `Record<string, never>`, so these are hand-mirrored per design.md §2).
 */

export interface AssignedCourierView {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  vehicleType: string;
  vehiclePlate: string | null;
}

export interface LocalityView {
  city: string;
  stateOrProvince: string;
  countryCode: string;
}

export interface AddressValueView extends LocalityView {
  contactName: string;
  contactPhone: string;
  line1: string;
  line2: string | null;
  postalCode: string;
  instructions: string | null;
}

/** Locality + postal code only (courier with an ended assignment). */
export interface RedactedAddressView extends LocalityView {
  postalCode: string;
}

export interface PackageView {
  description: string;
  weightGrams: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  declaredValueCents: number;
  currency: string;
  specialInstructions: string | null;
}

export interface ShipmentSummaryView {
  id: string;
  trackingNumber: string;
  status: ShipmentStatus;
  serviceLevel: ServiceLevel;
  package: { description: string };
  pickup: LocalityView;
  delivery: LocalityView;
  estimatedDeliveryAt: string | null;
  currentCourier: AssignedCourierView | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentDetailView {
  id: string;
  trackingNumber: string;
  status: ShipmentStatus;
  serviceLevel: ServiceLevel;
  package: PackageView;
  pickupAddress: AddressValueView | RedactedAddressView;
  deliveryAddress: AddressValueView | RedactedAddressView;
  currentCourier: AssignedCourierView | null;
  estimatedDeliveryAt: string | null;
  confirmedAt: string | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  inTransitAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  deliveryFailedAt: string | null;
  returnedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineEventView {
  sequence: number;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  description: string;
  reasonCode: string | null;
  locationText: string | null;
  visibility: string;
  occurredAt: string;
}

export interface TrackingTimelineView {
  shipment: ShipmentSummaryView;
  events: TimelineEventView[];
}

/** A paginated collection envelope's `data` for shipment lists. */
export interface Paginated<T> {
  items: T[];
}
