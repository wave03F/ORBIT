/**
 * Tracking subscription contracts (Requirements 8.1.6–8.1.7). A payload must be
 * exactly `{ shipmentId: UUID }`; acknowledgements have exactly the positive or
 * negative shape below.
 */

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type SubscriptionAck =
  | { readonly success: true; readonly data: { readonly shipmentId: string } }
  | {
      readonly success: false;
      readonly error: { readonly code: string; readonly message: string };
    };

export function positiveAck(shipmentId: string): SubscriptionAck {
  return { success: true, data: { shipmentId } };
}

export function negativeAck(code: string, message: string): SubscriptionAck {
  return { success: false, error: { code, message } };
}

/**
 * Validate a subscription payload. The object must contain exactly one
 * `shipmentId` property holding a canonical UUID.
 */
export function parseSubscriptionPayload(
  payload: unknown,
): { ok: true; shipmentId: string } | { ok: false } {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { ok: false };
  }
  const keys = Object.keys(payload);
  if (keys.length !== 1 || keys[0] !== 'shipmentId') {
    return { ok: false };
  }
  const value = (payload as { shipmentId: unknown }).shipmentId;
  if (typeof value !== 'string' || !CANONICAL_UUID.test(value)) {
    return { ok: false };
  }
  return { ok: true, shipmentId: value };
}

/** The only server-originated domain event names in version 1 (8.2.7). */
export const SERVER_EVENT_NAMES = {
  statusUpdated: 'shipment:status-updated',
  assignmentUpdated: 'shipment:assignment-updated',
  locationUpdated: 'shipment:location-updated',
  notificationCreated: 'notification:created',
} as const;

/** Map a CommitPlan emission kind to its server event name. */
export function eventNameForKind(kind: string): string | null {
  switch (kind) {
    case 'shipment-status':
      return SERVER_EVENT_NAMES.statusUpdated;
    case 'shipment-assignment':
      return SERVER_EVENT_NAMES.assignmentUpdated;
    case 'shipment-location':
      return SERVER_EVENT_NAMES.locationUpdated;
    case 'notification':
      return SERVER_EVENT_NAMES.notificationCreated;
    default:
      return null;
  }
}

/** Exact connection-error payloads (Requirements 8.1.3–8.1.4). */
export const CONNECT_ERRORS = {
  authenticationRequired: {
    code: 'AUTHENTICATION_REQUIRED',
    message: 'Authentication required',
  },
  invalidToken: { code: 'INVALID_TOKEN', message: 'Invalid access token' },
} as const;
