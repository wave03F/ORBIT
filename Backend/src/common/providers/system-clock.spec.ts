import { SystemClock } from './system-clock';

describe('SystemClock', () => {
  const clock = new SystemClock();

  it('now() returns the current wall-clock Date', () => {
    const before = Date.now();
    const value = clock.now();
    const after = Date.now();
    expect(value).toBeInstanceOf(Date);
    expect(value.getTime()).toBeGreaterThanOrEqual(before);
    expect(value.getTime()).toBeLessThanOrEqual(after);
  });

  it('monotonicMilliseconds() returns a non-negative number', () => {
    expect(clock.monotonicMilliseconds()).toBeGreaterThanOrEqual(0);
  });

  it('monotonicMilliseconds() is non-decreasing across successive calls', () => {
    const first = clock.monotonicMilliseconds();
    const second = clock.monotonicMilliseconds();
    expect(second).toBeGreaterThanOrEqual(first);
  });
});
