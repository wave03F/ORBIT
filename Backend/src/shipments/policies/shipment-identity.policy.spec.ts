import {
  equivalentPickupAndDelivery,
  MAX_TRACKING_CANDIDATES,
  normalizeAddressField,
  TRACKING_NUMBER_PATTERN,
  TrackingNumberGenerator,
} from './shipment-identity.policy';
import type { SecureRandomSource } from '../../common/ports/secure-random.port';

function source(value: string): SecureRandomSource {
  return {
    alphaNumeric: jest.fn().mockReturnValue(value),
    bytes: jest.fn().mockReturnValue(new Uint8Array()),
  };
}

const baseAddress = {
  line1: '100 Orbit Way',
  line2: null as string | null,
  city: 'Austin',
  stateOrProvince: 'Texas',
  postalCode: '78701',
  countryCode: 'US',
};

describe('TrackingNumberGenerator', () => {
  it('produces ORB- plus twelve characters from the secure source', () => {
    const random = source('ABCDEF123456');
    const generator = new TrackingNumberGenerator(random);
    const candidate = generator.candidate();
    expect(candidate).toBe('ORB-ABCDEF123456');
    expect(candidate).toMatch(TRACKING_NUMBER_PATTERN);
    expect(random.alphaNumeric).toHaveBeenCalledWith(12);
  });

  it('caps candidate inserts at five', () => {
    expect(MAX_TRACKING_CANDIDATES).toBe(5);
  });
});

describe('normalizeAddressField', () => {
  it('trims, collapses internal whitespace, and case-folds', () => {
    expect(normalizeAddressField('  100   Orbit \t Way ')).toBe('100 orbit way');
  });

  it('treats null and undefined as empty', () => {
    expect(normalizeAddressField(null)).toBe('');
    expect(normalizeAddressField(undefined)).toBe('');
  });
});

describe('equivalentPickupAndDelivery', () => {
  it('detects identical addresses', () => {
    expect(equivalentPickupAndDelivery(baseAddress, { ...baseAddress })).toBe(true);
  });

  it('treats case, spacing, and null line2 differences as identical', () => {
    expect(
      equivalentPickupAndDelivery(baseAddress, {
        ...baseAddress,
        line1: '100   ORBIT   WAY',
        city: 'AUSTIN',
        line2: undefined,
      }),
    ).toBe(true);
  });

  it.each([
    ['line1', { line1: '200 Delivery Ave' }],
    ['city', { city: 'Dallas' }],
    ['stateOrProvince', { stateOrProvince: 'Nevada' }],
    ['postalCode', { postalCode: '75201' }],
    ['countryCode', { countryCode: 'CA' }],
    ['line2', { line2: 'Suite 4' }],
  ])('detects a difference in %s', (_field, override) => {
    expect(equivalentPickupAndDelivery(baseAddress, { ...baseAddress, ...override })).toBe(false);
  });
});
