/**
 * Password hashing port. Abstracted so services depend on an interface and
 * tests can inject a deterministic double. The production implementation uses
 * bcrypt at cost 12 (Requirements 3.1.1, 3.1.14).
 */
export interface PasswordHasher {
  /** Hash a plaintext password, producing a bcrypt cost-12 hash. */
  hash(plaintext: string): Promise<string>;
  /** Constant-time-ish verify of a plaintext against a stored hash. */
  verify(plaintext: string, storedHash: string): Promise<boolean>;
  /**
   * Verify against a precomputed dummy hash to equalize timing when no user
   * matches, so unknown-email and wrong-password paths are indistinguishable
   * (Requirement 3.1.8).
   */
  verifyDummy(plaintext: string): Promise<void>;
}

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');
