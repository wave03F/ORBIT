import { createHash } from 'node:crypto';

/**
 * Produce the 64-character lowercase hexadecimal SHA-256 hash of a complete
 * Refresh_Token string (Requirement 3.2.5). Only this hash is persisted; the
 * plaintext token is returned once in the Auth_Response that creates it and is
 * never stored.
 */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
