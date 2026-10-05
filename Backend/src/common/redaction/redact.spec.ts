import { redact } from './redact';

describe('redact', () => {
  it('redacts secret and PII fields at the top level', () => {
    const result = redact({
      password: 'p',
      email: 'a@b.test',
      phone: '+100',
      keep: 'visible',
    }) as Record<string, unknown>;
    expect(result.password).toBe('[REDACTED]');
    expect(result.email).toBe('[REDACTED]');
    expect(result.phone).toBe('[REDACTED]');
    expect(result.keep).toBe('visible');
  });

  it('is case-insensitive on field names', () => {
    const result = redact({ PassWord: 'p', EMAIL: 'x', Authorization: 'Bearer t' }) as Record<
      string,
      unknown
    >;
    expect(result.PassWord).toBe('[REDACTED]');
    expect(result.EMAIL).toBe('[REDACTED]');
    expect(result.Authorization).toBe('[REDACTED]');
  });

  it('redacts nested values at every depth', () => {
    const result = redact({
      user: { profile: { email: 'x', name: 'ok' } },
      list: [{ latitude: 1 }, { longitude: 2 }],
    }) as {
      user: { profile: { email: string; name: string } };
      list: Array<Record<string, unknown>>;
    };
    expect(result.user.profile.email).toBe('[REDACTED]');
    expect(result.user.profile.name).toBe('ok');
    expect(result.list[0]?.latitude).toBe('[REDACTED]');
    expect(result.list[1]?.longitude).toBe('[REDACTED]');
  });

  it('does not mutate the input', () => {
    const input = { password: 'p', nested: { email: 'x' } };
    redact(input);
    expect(input.password).toBe('p');
    expect(input.nested.email).toBe('x');
  });

  it('handles cycles safely', () => {
    const a: Record<string, unknown> = { name: 'ok' };
    a.self = a;
    const result = redact(a) as Record<string, unknown>;
    expect(result.name).toBe('ok');
    expect(result.self).toBe('[REDACTED]');
  });

  it('passes through primitives', () => {
    expect(redact('string')).toBe('string');
    expect(redact(42)).toBe(42);
    expect(redact(null)).toBeNull();
  });

  it('redacts coordinate and measurement fields', () => {
    const result = redact({
      accuracyMeters: 5,
      headingDegrees: 90,
      speedMetersPerSecond: 2,
    }) as Record<string, unknown>;
    expect(result.accuracyMeters).toBe('[REDACTED]');
    expect(result.headingDegrees).toBe('[REDACTED]');
    expect(result.speedMetersPerSecond).toBe('[REDACTED]');
  });
});
