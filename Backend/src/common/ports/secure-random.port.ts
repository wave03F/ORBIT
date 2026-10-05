/**
 * Cryptographically secure randomness source, injectable so tracking-number
 * collision, token, and generated-input tests can be made deterministic.
 */
export interface SecureRandomSource {
  /** Uppercase alphanumeric string of the requested length. */
  alphaNumeric(length: number): string;
  /** Raw random bytes of the requested length. */
  bytes(length: number): Uint8Array;
}

export const SECURE_RANDOM_SOURCE = Symbol('SECURE_RANDOM_SOURCE');
