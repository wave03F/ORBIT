import { Inject, Injectable } from '@nestjs/common';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { SLIDING_WINDOW_LIMITER } from '../common/ports/rate-limiter.port';
import type { SlidingWindowLimiter } from '../common/ports/rate-limiter.port';

/** Rolling failed-login window: 5 failures per 900 seconds (Requirement 3.1.9–3.1.11). */
const MAX_FAILURES = 5;
const WINDOW_MS = 900_000;

export interface LoginAdmission {
  readonly admitted: boolean;
  readonly retryAfterSeconds?: number;
}

/**
 * Atomic rolling failed-login limiter keyed by the normalized email plus the
 * source IP (Requirement 3.1.9–3.1.12). `check` is read-only and decides
 * whether password verification may proceed; `recordFailure` counts exactly one
 * failure; `clear` resets the pair after a committed successful login.
 */
@Injectable()
export class LoginFailureLimiter {
  constructor(
    @Inject(SLIDING_WINDOW_LIMITER)
    private readonly limiter: SlidingWindowLimiter<string>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private key(normalizedEmail: string, sourceIp: string): string {
    return `login:${normalizedEmail}|${sourceIp}`;
  }

  /**
   * Decide admission without recording. When the pair already has five failures
   * inside the window, admission is denied with a Retry-After equal to the
   * ceiling of seconds until the oldest counted failure leaves the window.
   */
  check(normalizedEmail: string, sourceIp: string): LoginAdmission {
    const nowMs = this.clock.now().getTime();
    const result = this.limiter.inspect(
      this.key(normalizedEmail, sourceIp),
      nowMs,
      MAX_FAILURES,
      WINDOW_MS,
    );
    if (result.allowed) {
      return { admitted: true };
    }
    return { admitted: false, retryAfterSeconds: result.retryAfterSeconds };
  }

  /** Record exactly one failed attempt for the pair. */
  recordFailure(normalizedEmail: string, sourceIp: string): void {
    const nowMs = this.clock.now().getTime();
    this.limiter.admit(this.key(normalizedEmail, sourceIp), nowMs, MAX_FAILURES, WINDOW_MS);
  }

  /** Clear the failed-attempt count after a successful login commits. */
  clear(normalizedEmail: string, sourceIp: string): void {
    this.limiter.clear(this.key(normalizedEmail, sourceIp));
  }
}
