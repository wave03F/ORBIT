/**
 * Seed configuration validation (Requirement 2.3.10). Validated before any
 * write; invalid configuration causes a non-zero exit with no row changes.
 */

const RESERVED_DEMO_EMAILS = new Set(['customer@orbit.local', 'courier@orbit.local']);

export interface SeedConfig {
  adminEmail: string;
  adminPassword: string;
}

export class SeedConfigError extends Error {
  readonly fieldName: string;
  constructor(fieldName: string, message: string) {
    super(`${fieldName}: ${message}`);
    this.name = 'SeedConfigError';
    this.fieldName = fieldName;
  }
}

/** Normalize an email: trim + lowercase. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Strong_Password: 8-72 chars, upper, lower, digit, non-alphanumeric; whitespace preserved. */
export function isStrongPassword(value: string): boolean {
  if (value.length < 8 || value.length > 72) {
    return false;
  }
  const hasUpper = /[A-Z]/.test(value);
  const hasLower = /[a-z]/.test(value);
  const hasDigit = /[0-9]/.test(value);
  const hasSpecial = /[^A-Za-z0-9]/.test(value);
  return hasUpper && hasLower && hasDigit && hasSpecial;
}

/** Minimal Normalized_Email acceptance: non-empty, <=254, contains one '@'. */
export function isNormalizedEmailShape(email: string): boolean {
  if (email.length === 0 || email.length > 254) {
    return false;
  }
  if (email !== email.trim().toLowerCase()) {
    return false;
  }
  // Simple structural check: local@domain with a dot in the domain.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Validate and resolve seed configuration from an environment-like record.
 * Throws SeedConfigError on any violation (Requirement 2.3.10).
 */
export function resolveSeedConfig(env: {
  SEED_ADMIN_EMAIL?: string | undefined;
  SEED_ADMIN_PASSWORD?: string | undefined;
  [key: string]: string | undefined;
}): SeedConfig {
  const adminPassword = env.SEED_ADMIN_PASSWORD;
  if (adminPassword === undefined || adminPassword === '') {
    throw new SeedConfigError('SEED_ADMIN_PASSWORD', 'is required');
  }
  if (!isStrongPassword(adminPassword)) {
    throw new SeedConfigError('SEED_ADMIN_PASSWORD', 'must satisfy Strong_Password rules');
  }

  const rawEmail = env.SEED_ADMIN_EMAIL ?? 'admin@orbit.local';
  const adminEmail = normalizeEmail(rawEmail);
  if (!isNormalizedEmailShape(adminEmail)) {
    throw new SeedConfigError('SEED_ADMIN_EMAIL', 'must be a valid Normalized_Email');
  }
  if (RESERVED_DEMO_EMAILS.has(adminEmail)) {
    throw new SeedConfigError(
      'SEED_ADMIN_EMAIL',
      'must not equal a reserved demo email (customer@orbit.local or courier@orbit.local)',
    );
  }

  return { adminEmail, adminPassword };
}

export { RESERVED_DEMO_EMAILS };
