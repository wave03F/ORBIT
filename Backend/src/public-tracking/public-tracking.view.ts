import { createHash } from 'node:crypto';

/** Exactly the three locality fields exposed publicly (Requirement 11.1.3). */
export interface PublicLocalityView {
  readonly city: string;
  readonly stateOrProvince: string;
  readonly countryCode: string;
}

/** Exactly the five public event fields (Requirement 11.1.5). */
export interface PublicEventView {
  readonly type: string;
  readonly toStatus: string | null;
  readonly description: string;
  readonly locationText: string | null;
  readonly occurredAt: string;
}

/** Exactly the three approximate location fields (Requirement 11.2.6). */
export interface ApproximateLocationView {
  readonly latitude: number;
  readonly longitude: number;
  readonly recordedAt: string;
}

/** The complete public projection (Requirement 11.1.2). */
export interface PublicTrackingView {
  readonly trackingNumber: string;
  readonly status: string;
  readonly serviceLevel: string;
  readonly origin: PublicLocalityView;
  readonly destination: PublicLocalityView;
  readonly estimatedDeliveryAt: string | null;
  readonly deliveredAt: string | null;
  readonly lastUpdatedAt: string;
  readonly events: readonly PublicEventView[];
  readonly courierLocation?: ApproximateLocationView;
}

/** Statuses during which a public approximate location may appear (11.2.4). */
export const PUBLIC_ACTIVE_STATUSES = [
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
] as const;

/**
 * Round to `places` decimals with exact halves going away from zero and
 * negative zero normalized to zero (Requirement 11.2.5).
 */
export function roundHalfAwayFromZero(value: number, places: number): number {
  const factor = 10 ** places;
  const scaled = value * factor;
  // Correct binary representation error before testing the exact half.
  const corrected = Number(scaled.toPrecision(12));
  const rounded = corrected < 0 ? -Math.round(-corrected) : Math.round(corrected);
  const result = rounded / factor;
  // Normalize -0 to 0 so the serialized value never shows a negative zero.
  return result === 0 ? 0 : result;
}

/**
 * Serialize a view to a canonical JSON string. Property order is fixed by the
 * explicit key lists, null values are retained, event order is preserved, and
 * an absent `courierLocation` is omitted entirely, so the digest distinguishes
 * presence from absence (Requirements 11.1.16–11.1.18, 11.2.13).
 */
export function canonicalizePublicTrackingView(view: PublicTrackingView): string {
  const locality = (value: PublicLocalityView): unknown => ({
    city: value.city,
    stateOrProvince: value.stateOrProvince,
    countryCode: value.countryCode,
  });

  const canonical: Record<string, unknown> = {
    trackingNumber: view.trackingNumber,
    status: view.status,
    serviceLevel: view.serviceLevel,
    origin: locality(view.origin),
    destination: locality(view.destination),
    estimatedDeliveryAt: view.estimatedDeliveryAt,
    deliveredAt: view.deliveredAt,
    lastUpdatedAt: view.lastUpdatedAt,
    events: view.events.map((event) => ({
      type: event.type,
      toStatus: event.toStatus,
      description: event.description,
      locationText: event.locationText,
      occurredAt: event.occurredAt,
    })),
  };
  if (view.courierLocation !== undefined) {
    canonical.courierLocation = {
      latitude: view.courierLocation.latitude,
      longitude: view.courierLocation.longitude,
      recordedAt: view.courierLocation.recordedAt,
    };
  }
  return JSON.stringify(canonical);
}

/**
 * Compute the quoted SHA-256 base64url ETag over the canonical view only; no
 * envelope metadata participates (Requirement 11.1.16).
 */
export function publicTrackingEtag(view: PublicTrackingView): string {
  const digest = createHash('sha256')
    .update(canonicalizePublicTrackingView(view), 'utf8')
    .digest('base64url');
  return `"${digest}"`;
}

/**
 * Match `If-None-Match` against the current validator. A complete
 * comma-separated member or `*` matches; a partial or weak form does not
 * (Requirement 11.1.19).
 */
export function ifNoneMatchMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined) {
    return false;
  }
  const members = header.split(',').map((member) => member.trim());
  if (members.includes('*')) {
    return true;
  }
  return members.includes(etag);
}
