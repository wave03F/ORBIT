/**
 * Email normalization (Requirement 3.1.1, Normalized_Email). A trimmed,
 * lowercase email no longer than 254 characters. Normalization is the single
 * uniqueness domain for user emails, so every write and lookup must pass
 * through this function.
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}
