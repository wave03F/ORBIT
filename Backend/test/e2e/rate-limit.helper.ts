import type { INestApplication } from '@nestjs/common';
import { SLIDING_WINDOW_LIMITER } from '../../src/common/ports/rate-limiter.port';
import { InMemorySlidingWindowLimiter } from '../../src/common/providers/in-memory-sliding-window.limiter';

/**
 * Reset process-local rate-limit state so each end-to-end spec is independently
 * executable (Requirement 14.1.4). The default and login limiters are keyed by
 * source IP, and every spec connects from the same loopback address, so a
 * previous spec would otherwise consume the unauthenticated window.
 */
export function resetRateLimits(app: INestApplication): void {
  const limiter = app.get<InMemorySlidingWindowLimiter<string>>(SLIDING_WINDOW_LIMITER, {
    strict: false,
  });
  limiter?.reset();
}
