import {
  isNormalizedEmailShape,
  isStrongPassword,
  normalizeEmail,
  resolveSeedConfig,
  SeedConfigError,
} from './seed-config';

describe('isStrongPassword', () => {
  it('accepts an 8-72 char password with all classes', () => {
    expect(isStrongPassword('Strong_Password1')).toBe(true);
    expect(isStrongPassword('Aa1!aaaa')).toBe(true);
  });
  it('rejects when a character class is missing', () => {
    expect(isStrongPassword('alllowercase1!')).toBe(false);
    expect(isStrongPassword('ALLUPPER1!')).toBe(false);
    expect(isStrongPassword('NoDigits!!')).toBe(false);
    expect(isStrongPassword('NoSpecial1')).toBe(false);
  });
  it('rejects out-of-length values', () => {
    expect(isStrongPassword('Aa1!aaa')).toBe(false); // 7
    expect(isStrongPassword('Aa1!' + 'a'.repeat(69))).toBe(false); // 73
  });
  it('preserves whitespace as valid special-char content', () => {
    expect(isStrongPassword('Aa1 aaaa')).toBe(true);
  });
});

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Admin@Orbit.Local ')).toBe('admin@orbit.local');
  });
});

describe('isNormalizedEmailShape', () => {
  it('accepts a normalized email', () => {
    expect(isNormalizedEmailShape('admin@orbit.local')).toBe(true);
  });
  it('rejects non-normalized or malformed', () => {
    expect(isNormalizedEmailShape('Admin@Orbit.Local')).toBe(false);
    expect(isNormalizedEmailShape('no-at-sign')).toBe(false);
    expect(isNormalizedEmailShape('a@b')).toBe(false);
    expect(isNormalizedEmailShape('')).toBe(false);
  });
});

describe('resolveSeedConfig', () => {
  it('defaults admin email to admin@orbit.local', () => {
    const config = resolveSeedConfig({ SEED_ADMIN_PASSWORD: 'Strong_Password1' });
    expect(config.adminEmail).toBe('admin@orbit.local');
  });

  it('throws when password is absent or weak', () => {
    expect(() => resolveSeedConfig({})).toThrow(SeedConfigError);
    expect(() => resolveSeedConfig({ SEED_ADMIN_PASSWORD: 'weak' })).toThrow(SeedConfigError);
  });

  it('rejects reserved demo emails', () => {
    expect(() =>
      resolveSeedConfig({
        SEED_ADMIN_PASSWORD: 'Strong_Password1',
        SEED_ADMIN_EMAIL: 'customer@orbit.local',
      }),
    ).toThrow(SeedConfigError);
    expect(() =>
      resolveSeedConfig({
        SEED_ADMIN_PASSWORD: 'Strong_Password1',
        SEED_ADMIN_EMAIL: 'courier@orbit.local',
      }),
    ).toThrow(SeedConfigError);
  });

  it('normalizes a supplied admin email', () => {
    const config = resolveSeedConfig({
      SEED_ADMIN_PASSWORD: 'Strong_Password1',
      SEED_ADMIN_EMAIL: '  Ops@Orbit.Local ',
    });
    expect(config.adminEmail).toBe('ops@orbit.local');
  });
});
