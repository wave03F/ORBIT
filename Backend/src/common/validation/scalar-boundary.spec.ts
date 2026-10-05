import { isIntegerInRange, isOneOf, isStringLengthInRange } from './scalar-boundary';

describe('scalar-boundary', () => {
  it('isIntegerInRange accepts inside and rejects outside/non-integers', () => {
    expect(isIntegerInRange(5, 1, 10)).toBe(true);
    expect(isIntegerInRange(1, 1, 10)).toBe(true);
    expect(isIntegerInRange(10, 1, 10)).toBe(true);
    expect(isIntegerInRange(0, 1, 10)).toBe(false);
    expect(isIntegerInRange(11, 1, 10)).toBe(false);
    expect(isIntegerInRange(5.5, 1, 10)).toBe(false);
    expect(isIntegerInRange('5', 1, 10)).toBe(false);
  });

  it('isStringLengthInRange checks length bounds', () => {
    expect(isStringLengthInRange('ab', 1, 3)).toBe(true);
    expect(isStringLengthInRange('', 1, 3)).toBe(false);
    expect(isStringLengthInRange('abcd', 1, 3)).toBe(false);
    expect(isStringLengthInRange(5, 1, 3)).toBe(false);
  });

  it('isOneOf narrows to allowed values', () => {
    expect(isOneOf('A', ['A', 'B'])).toBe(true);
    expect(isOneOf('C', ['A', 'B'])).toBe(false);
    expect(isOneOf(1, ['A', 'B'])).toBe(false);
  });
});
