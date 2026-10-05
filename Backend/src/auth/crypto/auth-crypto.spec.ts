import { normalizeEmail } from './email.util';
import { hashRefreshToken } from './refresh-token-hash.util';
import { IsStrongPasswordConstraint } from '../../common/validation/strong-password.validator';

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  User@Example.COM ')).toBe('user@example.com');
  });

  it('collapses case/whitespace variants to one domain', () => {
    const variants = ['a@b.com', 'A@B.com', '  a@b.COM  ', 'A@b.Com'];
    const normalized = new Set(variants.map(normalizeEmail));
    expect(normalized.size).toBe(1);
  });
});

describe('hashRefreshToken', () => {
  it('produces a 64-char lowercase hex SHA-256 hash', () => {
    const hash = hashRefreshToken('some.jwt.token');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic and distinct per input', () => {
    expect(hashRefreshToken('x')).toBe(hashRefreshToken('x'));
    expect(hashRefreshToken('x')).not.toBe(hashRefreshToken('y'));
  });
});

describe('IsStrongPasswordConstraint', () => {
  const c = new IsStrongPasswordConstraint();

  it('accepts a compliant password', () => {
    expect(c.validate('Str0ng!pass')).toBe(true);
  });

  it('rejects when a character class is missing', () => {
    expect(c.validate('weakpassword')).toBe(false); // no upper/digit/symbol
    expect(c.validate('NOLOWER1!')).toBe(false); // no lowercase
    expect(c.validate('NoDigits!')).toBe(false); // no digit
    expect(c.validate('NoSymbol1')).toBe(false); // no symbol
  });

  it('rejects out-of-length values and preserves whitespace', () => {
    expect(c.validate('Ab1!')).toBe(false); // too short
    expect(c.validate(`Aa1!${'x'.repeat(69)}`)).toBe(false); // 73 chars
    expect(c.validate('Aa1! with space')).toBe(true); // whitespace is significant
  });

  it('rejects non-strings', () => {
    expect(c.validate(undefined)).toBe(false);
    expect(c.validate(12345678)).toBe(false);
  });
});
