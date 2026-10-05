import { CryptoSecureRandomSource } from './crypto-secure-random.source';

describe('CryptoSecureRandomSource', () => {
  const source = new CryptoSecureRandomSource();

  it('produces uppercase alphanumeric strings of the requested length', () => {
    for (let len = 1; len <= 20; len += 1) {
      const value = source.alphaNumeric(len);
      expect(value).toHaveLength(len);
      expect(value).toMatch(/^[A-Z0-9]+$/);
    }
  });

  it('produces an empty string for length 0', () => {
    expect(source.alphaNumeric(0)).toBe('');
  });

  it('rejects negative or non-integer lengths', () => {
    expect(() => source.alphaNumeric(-1)).toThrow();
    expect(() => source.alphaNumeric(1.5)).toThrow();
  });

  it('produces requested number of bytes', () => {
    expect(source.bytes(16)).toHaveLength(16);
  });

  it('produces varied output across calls', () => {
    const values = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      values.add(source.alphaNumeric(12));
    }
    // Collisions in 50 twelve-char samples are astronomically unlikely.
    expect(values.size).toBe(50);
  });
});
