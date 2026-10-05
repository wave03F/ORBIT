import { isValidRequestId, resolveRequestId } from './request-id.util';

describe('request-id util', () => {
  const gen = (): string => 'generated-uuid';

  it('accepts printable ASCII 1..100 chars', () => {
    expect(isValidRequestId('abc-123')).toBe(true);
    expect(isValidRequestId('x')).toBe(true);
    expect(isValidRequestId('a'.repeat(100))).toBe(true);
  });

  it('rejects empty, too long, or non-printable values', () => {
    expect(isValidRequestId('')).toBe(false);
    expect(isValidRequestId('a'.repeat(101))).toBe(false);
    expect(isValidRequestId('has space')).toBe(false);
    expect(isValidRequestId('tab\there')).toBe(false);
    expect(isValidRequestId(undefined)).toBe(false);
    expect(isValidRequestId(null)).toBe(false);
  });

  it('preserves a valid supplied id', () => {
    expect(resolveRequestId('valid-id', gen)).toBe('valid-id');
  });

  it('generates a uuid for an invalid or absent id', () => {
    expect(resolveRequestId(undefined, gen)).toBe('generated-uuid');
    expect(resolveRequestId('has space', gen)).toBe('generated-uuid');
  });
});
