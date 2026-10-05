/**
 * Clock abstraction so time-dependent behavior (token expiry, rate windows,
 * lifecycle timestamps, shutdown deadlines) is deterministic in tests.
 */
export interface Clock {
  /** Current wall-clock instant. */
  now(): Date;
  /** Monotonic milliseconds for duration measurement; not wall-clock. */
  monotonicMilliseconds(): number;
}

export const CLOCK = Symbol('CLOCK');
