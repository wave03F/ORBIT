export interface Admission {
  readonly allowed: boolean;
  readonly retryAfterSeconds?: number;
}

/**
 * Generic in-memory sliding-window limiter. Version 1 runs one API process
 * and requires no Redis. `admit` performs an atomic check-and-record;
 * `inspect` is a read-only check that does not record an admission.
 */
export interface SlidingWindowLimiter<K> {
  admit(key: K, nowMs: number, limit: number, windowMs: number): Admission;
  inspect(key: K, nowMs: number, limit: number, windowMs: number): Admission;
  clear(key: K): void;
}

export const SLIDING_WINDOW_LIMITER = Symbol('SLIDING_WINDOW_LIMITER');
