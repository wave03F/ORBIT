import { LoginFailureLimiter } from './login-failure.limiter';
import { InMemorySlidingWindowLimiter } from '../common/providers/in-memory-sliding-window.limiter';
import type { Clock } from '../common/ports/clock.port';

class MutableClock implements Clock {
  nowMs = 0;
  now(): Date {
    return new Date(this.nowMs);
  }
  monotonicMilliseconds(): number {
    return this.nowMs;
  }
}

describe('LoginFailureLimiter', () => {
  it('admits failures one through five and rejects the sixth attempt', () => {
    const clock = new MutableClock();
    const limiter = new LoginFailureLimiter(new InMemorySlidingWindowLimiter(), clock);
    for (let i = 0; i < 5; i += 1) {
      expect(limiter.check('u@example.com', '127.0.0.1').admitted).toBe(true);
      limiter.recordFailure('u@example.com', '127.0.0.1');
    }
    const denied = limiter.check('u@example.com', '127.0.0.1');
    expect(denied.admitted).toBe(false);
    expect(denied.retryAfterSeconds).toBe(900);
  });

  it('isolates email/IP pairs, clears success, and expires rolling failures', () => {
    const clock = new MutableClock();
    const limiter = new LoginFailureLimiter(new InMemorySlidingWindowLimiter(), clock);
    for (let i = 0; i < 5; i += 1) limiter.recordFailure('u@example.com', '127.0.0.1');
    expect(limiter.check('u@example.com', '127.0.0.2').admitted).toBe(true);
    expect(limiter.check('other@example.com', '127.0.0.1').admitted).toBe(true);
    limiter.clear('u@example.com', '127.0.0.1');
    expect(limiter.check('u@example.com', '127.0.0.1').admitted).toBe(true);
    for (let i = 0; i < 5; i += 1) limiter.recordFailure('u@example.com', '127.0.0.1');
    clock.nowMs = 900_001;
    expect(limiter.check('u@example.com', '127.0.0.1').admitted).toBe(true);
  });
});
