import { TRACKING_NUMBER_PATTERN } from '../shipments/policies/shipment-identity.policy';

/** Maximum canonical QR payload length (Requirement 10.1.2). */
export const MAX_QR_PAYLOAD_LENGTH = 2048;

/**
 * Build the canonical QR payload: exactly the normalized base URL, one `/`,
 * and the tracking number, with no additional character (Requirement 10.1.2).
 */
export function canonicalQrPayload(baseUrl: string, trackingNumber: string): string {
  const payload = `${baseUrl}/${trackingNumber}`;
  if (payload.length > MAX_QR_PAYLOAD_LENGTH) {
    throw new Error('canonical QR payload exceeds the maximum length');
  }
  return payload;
}

/**
 * Recover the tracking number from a supplied payload by reconstructing the
 * canonical payload and comparing the complete strings byte for byte.
 *
 * Parsing is purely local: no DNS lookup, HTTP request, redirect, or external
 * call occurs, and no normalization, decoding, or case folding is applied to
 * the supplied value (Requirements 10.1.12, 10.1.13, 10.1.17).
 *
 * @returns the tracking number, or `null` when the payload is noncanonical.
 */
export function extractCanonicalTrackingNumber(baseUrl: string, payload: string): string | null {
  if (payload.length === 0 || payload.length > MAX_QR_PAYLOAD_LENGTH) {
    return null;
  }
  const prefix = `${baseUrl}/`;
  if (!payload.startsWith(prefix)) {
    return null;
  }
  const candidate = payload.slice(prefix.length);
  if (!TRACKING_NUMBER_PATTERN.test(candidate)) {
    return null;
  }
  // Byte-for-byte equality rejects any trailing character, query, fragment,
  // percent encoding, or case difference that survived the checks above.
  if (payload !== `${baseUrl}/${candidate}`) {
    return null;
  }
  return candidate;
}
