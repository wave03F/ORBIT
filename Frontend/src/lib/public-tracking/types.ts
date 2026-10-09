/**
 * Public tracking projection mirrored from
 * src/public-tracking/public-tracking.view.ts (Requirement 14).
 */

export interface PublicLocalityView {
  city: string;
  stateOrProvince: string;
  countryCode: string;
}

export interface PublicEventView {
  type: string;
  toStatus: string | null;
  description: string;
  locationText: string | null;
  occurredAt: string;
}

export interface ApproximateLocationView {
  latitude: number;
  longitude: number;
  recordedAt: string;
}

export interface PublicTrackingView {
  trackingNumber: string;
  status: string;
  serviceLevel: string;
  origin: PublicLocalityView;
  destination: PublicLocalityView;
  estimatedDeliveryAt: string | null;
  deliveredAt: string | null;
  lastUpdatedAt: string;
  events: PublicEventView[];
  courierLocation?: ApproximateLocationView;
}
