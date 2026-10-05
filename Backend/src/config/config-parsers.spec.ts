import {
  normalizePublicTrackingBaseUrl,
  parseBoolean,
  parseCorsOrigins,
  parseEnum,
  parseHttpUrl,
  parseIntInRange,
} from './config-parsers';

describe('parseIntInRange', () => {
  it('parses a valid integer', () => {
    expect(parseIntInRange('5', { min: 1, max: 10 })).toBe(5);
  });
  it('uses the default when absent', () => {
    expect(parseIntInRange(undefined, { min: 1, max: 10, defaultValue: 7 })).toBe(7);
  });
  it('throws without a default when absent', () => {
    expect(() => parseIntInRange(undefined, { min: 1, max: 10 })).toThrow();
  });
  it('rejects out-of-range and non-integers', () => {
    expect(() => parseIntInRange('11', { min: 1, max: 10 })).toThrow();
    expect(() => parseIntInRange('0', { min: 1, max: 10 })).toThrow();
    expect(() => parseIntInRange('5.5', { min: 1, max: 10 })).toThrow();
    expect(() => parseIntInRange('abc', { min: 1, max: 10 })).toThrow();
  });
});

describe('parseBoolean', () => {
  it('parses literal true/false', () => {
    expect(parseBoolean('true', {})).toBe(true);
    expect(parseBoolean('false', {})).toBe(false);
  });
  it('uses default when absent', () => {
    expect(parseBoolean(undefined, { defaultValue: true })).toBe(true);
  });
  it('rejects other values', () => {
    expect(() => parseBoolean('1', {})).toThrow();
    expect(() => parseBoolean('yes', {})).toThrow();
  });
});

describe('parseEnum', () => {
  it('accepts allowed values', () => {
    expect(parseEnum('a', ['a', 'b'] as const, {})).toBe('a');
  });
  it('rejects disallowed values', () => {
    expect(() => parseEnum('c', ['a', 'b'] as const, {})).toThrow();
  });
  it('uses default when absent', () => {
    expect(parseEnum(undefined, ['a', 'b'] as const, { defaultValue: 'b' })).toBe('b');
  });
});

describe('parseHttpUrl', () => {
  it('accepts an http/https url with no path when path disallowed', () => {
    expect(parseHttpUrl('https://a.test', { allowPath: false, required: true })).toContain(
      'a.test',
    );
  });
  it('rejects credentials, query, fragment', () => {
    expect(() => parseHttpUrl('https://u:p@a.test', { allowPath: true, required: true })).toThrow();
    expect(() => parseHttpUrl('https://a.test?x=1', { allowPath: true, required: true })).toThrow();
    expect(() => parseHttpUrl('https://a.test#f', { allowPath: true, required: true })).toThrow();
  });
  it('rejects a path when disallowed', () => {
    expect(() =>
      parseHttpUrl('https://a.test/path', { allowPath: false, required: true }),
    ).toThrow();
  });
  it('returns undefined for optional absent', () => {
    expect(parseHttpUrl(undefined, { allowPath: true, required: false })).toBeUndefined();
  });
});

describe('parseCorsOrigins', () => {
  it('parses a list of distinct origins', () => {
    const result = parseCorsOrigins('http://a.test, https://b.test');
    expect(result.size).toBe(2);
  });
  it('rejects wildcard and duplicates', () => {
    expect(() => parseCorsOrigins('*')).toThrow();
    expect(() => parseCorsOrigins('http://a.test,http://a.test')).toThrow();
  });
  it('rejects empty input', () => {
    expect(() => parseCorsOrigins('')).toThrow();
    expect(() => parseCorsOrigins(undefined)).toThrow();
  });
});

describe('normalizePublicTrackingBaseUrl', () => {
  it('collapses a single trailing slash', () => {
    expect(normalizePublicTrackingBaseUrl('https://a.test/')).toBe('https://a.test');
  });
  it('keeps a path without trailing slash', () => {
    expect(normalizePublicTrackingBaseUrl('https://a.test/track')).toBe('https://a.test/track');
  });
});
