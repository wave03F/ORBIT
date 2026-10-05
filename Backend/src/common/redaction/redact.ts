/**
 * Recursive, case-insensitive field redaction (Requirements 1.2.25, 6.3.3–6.3.5).
 * Removes secrets, credentials, tokens, contact/address fields, and exact
 * coordinates from arbitrary nested structures at every depth.
 */

const REDACTED = '[REDACTED]';

/** Credential/secret field names (case-insensitive). */
const SECRET_FIELDS = new Set(
  [
    'password',
    'passwordHash',
    'currentPassword',
    'newPassword',
    'accessToken',
    'refreshToken',
    'token',
    'tokenHash',
    'authorization',
    'cookie',
    'jti',
    'jwt',
    'secret',
    'DATABASE_URL',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
  ].map((s) => s.toLowerCase()),
);

/** PII / location field names (case-insensitive). */
const PII_FIELDS = new Set(
  [
    'email',
    'phone',
    'contactName',
    'contactPhone',
    'line1',
    'line2',
    'postalCode',
    'instructions',
    'latitude',
    'longitude',
    'accuracyMeters',
    'headingDegrees',
    'speedMetersPerSecond',
  ].map((s) => s.toLowerCase()),
);

const DEFAULT_PROHIBITED = new Set<string>([...SECRET_FIELDS, ...PII_FIELDS]);

const MAX_DEPTH = 20;

/**
 * Return a deep copy with every prohibited field (by case-insensitive name)
 * replaced by a redaction marker. Cycles and excessive depth are handled
 * safely. Input is never mutated.
 */
export function redact(
  value: unknown,
  prohibited: ReadonlySet<string> = DEFAULT_PROHIBITED,
): unknown {
  return redactInternal(value, prohibited, 0, new WeakSet());
}

function redactInternal(
  value: unknown,
  prohibited: ReadonlySet<string>,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (depth > MAX_DEPTH) {
    return REDACTED;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value as object)) {
    return REDACTED;
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => redactInternal(item, prohibited, depth + 1, seen));
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (prohibited.has(key.toLowerCase())) {
      result[key] = REDACTED;
    } else {
      result[key] = redactInternal(entry, prohibited, depth + 1, seen);
    }
  }
  return result;
}

export const PROHIBITED_FIELDS = DEFAULT_PROHIBITED;
export const SECRET_FIELD_NAMES = SECRET_FIELDS;
export const PII_FIELD_NAMES = PII_FIELDS;
