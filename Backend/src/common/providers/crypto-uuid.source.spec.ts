import { CryptoUuidSource } from './crypto-uuid.source';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('CryptoUuidSource', () => {
  const source = new CryptoUuidSource();

  it('produces a canonical lowercase RFC 4122 version-4 UUID', () => {
    expect(source.v4()).toMatch(UUID_V4_RE);
  });

  it('produces unique values across many calls', () => {
    const values = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      values.add(source.v4());
    }
    expect(values.size).toBe(100);
  });
});
