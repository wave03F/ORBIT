import { Inject, Injectable } from '@nestjs/common';
import { SECURE_RANDOM_SOURCE } from '../../common/ports/secure-random.port';
import type { SecureRandomSource } from '../../common/ports/secure-random.port';

/** Tracking numbers are `ORB-` plus twelve uppercase alphanumeric characters. */
export const TRACKING_NUMBER_PATTERN = /^ORB-[A-Z0-9]{12}$/;

/** Maximum candidate inserts attempted during one creation (Requirement 5.1.6–5.1.7). */
export const MAX_TRACKING_CANDIDATES = 5;

/**
 * Generates tracking numbers from the injected cryptographically secure random
 * source. No client-controlled character ever reaches the generated value
 * (Requirement 5.1.5).
 */
@Injectable()
export class TrackingNumberGenerator {
  constructor(@Inject(SECURE_RANDOM_SOURCE) private readonly random: SecureRandomSource) {}

  candidate(): string {
    return `ORB-${this.random.alphaNumeric(12)}`;
  }
}

/**
 * Address identity comparison (Requirement 5.1.8). Pickup and delivery are
 * equivalent when every compared street/locality field matches after trimming,
 * Unicode case folding, and internal-whitespace collapse.
 */
export interface ComparableAddress {
  readonly line1: string;
  readonly line2?: string | null;
  readonly city: string;
  readonly stateOrProvince: string;
  readonly postalCode: string;
  readonly countryCode: string;
}

/** Trim, collapse internal whitespace, and case-fold a single field. */
export function normalizeAddressField(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** True when both addresses are identical under the normalization above. */
export function equivalentPickupAndDelivery(
  pickup: ComparableAddress,
  delivery: ComparableAddress,
): boolean {
  const fields: Array<keyof ComparableAddress> = [
    'line1',
    'line2',
    'city',
    'stateOrProvince',
    'postalCode',
    'countryCode',
  ];
  return fields.every(
    (field) =>
      normalizeAddressField(pickup[field] as string | null | undefined) ===
      normalizeAddressField(delivery[field] as string | null | undefined),
  );
}
