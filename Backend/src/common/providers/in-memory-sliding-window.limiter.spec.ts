import { InMemorySlidingWindowLimiter } from './in-memory-sliding-window.limiter';

describe('InMemorySlidingWindowLimiter', () => {
  it('admits up to the limit then rejects', () => {
    const limiter = new InMemorySlidingWindowLimiter<string>();
    const window = 1000;
    for (let i = 0; i < 3; i += 1) {
      expect(limiter.admit('k', i, 3, window).allowed).toBe(true);
    }
    const rejected = limiter.admit('k', 3, 3, window);
    expect(rejected.allowed).toBe(false);
    expect(rejected.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it('frees capacity after the window elapses', () => {
    const limiter = new InMemorySlidingWindowLimiter<string>();
    const window = 1000;
    limiter.admit('k', 0, 1, window);
    expect(limiter.admit('k', 500, 1, window).allowed).toBe(false);
    // After the first receipt leaves the window.
    expect(limiter.admit('k', 1001, 1, window).allowed).toBe(true);
  });

  it('inspect does not record an admission', () => {
    const limiter = new InMemorySlidingWindowLimiter<string>();
    const window = 1000;
    expect(limiter.inspect('k', 0, 1, window).allowed).toBe(true);
    // Still allowed because inspect did not consume capacity.
    expect(limiter.admit('k', 0, 1, window).allowed).toBe(true);
    expect(limiter.admit('k', 0, 1, window).allowed).toBe(false);
  });

  it('clear resets a key', () => {
    const limiter = new InMemorySlidingWindowLimiter<string>();
    const window = 1000;
    limiter.admit('k', 0, 1, window);
    limiter.clear('k');
    expect(limiter.admit('k', 0, 1, window).allowed).toBe(true);
  });

  it('isolates keys', () => {
    const limiter = new InMemorySlidingWindowLimiter<string>();
    const window = 1000;
    limiter.admit('a', 0, 1, window);
    expect(limiter.admit('b', 0, 1, window).allowed).toBe(true);
  });

  it('evicts least-recently-touched keys past capacity', () => {
    const limiter = new InMemorySlidingWindowLimiter<string>(2);
    const window = 100000;
    limiter.admit('a', 0, 5, window);
    limiter.admit('b', 1, 5, window);
    limiter.admit('c', 2, 5, window);
    // 'a' should have been evicted; it starts fresh.
    expect(limiter.admit('a', 3, 1, window).allowed).toBe(true);
  });
});
