import {
  canonicalizePublicTrackingView,
  ifNoneMatchMatches,
  PublicTrackingView,
  publicTrackingEtag,
  roundHalfAwayFromZero,
} from './public-tracking.view';

const BASE: PublicTrackingView = {
  trackingNumber: 'ORB-ABC123XYZ789',
  status: 'IN_TRANSIT',
  serviceLevel: 'STANDARD',
  origin: { city: 'Austin', stateOrProvince: 'Texas', countryCode: 'US' },
  destination: { city: 'Dallas', stateOrProvince: 'Texas', countryCode: 'US' },
  estimatedDeliveryAt: null,
  deliveredAt: null,
  lastUpdatedAt: '2026-07-01T00:00:00.000Z',
  events: [
    {
      type: 'STATUS_CHANGE',
      toStatus: 'CONFIRMED',
      description: 'Confirmed',
      locationText: null,
      occurredAt: '2026-06-30T00:00:00.000Z',
    },
    {
      type: 'STATUS_CHANGE',
      toStatus: 'IN_TRANSIT',
      description: 'In transit',
      locationText: 'Austin',
      occurredAt: '2026-06-30T06:00:00.000Z',
    },
  ],
};

describe('roundHalfAwayFromZero', () => {
  it.each([
    [1.005, 2, 1.01],
    [-1.005, 2, -1.01],
    [1.004, 2, 1],
    [2.675, 2, 2.68],
    [-2.675, 2, -2.68],
    [0.5, 0, 1],
    [-0.5, 0, -1],
    [1.5, 0, 2],
    [-1.5, 0, -2],
    [30.123456, 1, 30.1],
    [-97.75, 1, -97.8],
    [0, 2, 0],
  ])('rounds %s at %s places to %s', (value, places, expected) => {
    expect(roundHalfAwayFromZero(value, places)).toBe(expected);
  });

  it('normalizes negative zero to zero', () => {
    const result = roundHalfAwayFromZero(-0.001, 2);
    expect(result).toBe(0);
    expect(Object.is(result, -0)).toBe(false);
    expect(JSON.stringify({ latitude: result })).toBe('{"latitude":0}');
  });

  it('keeps zero decimal places as an integer', () => {
    expect(Number.isInteger(roundHalfAwayFromZero(30.6, 0))).toBe(true);
    expect(roundHalfAwayFromZero(30.6, 0)).toBe(31);
  });
});

describe('canonicalizePublicTrackingView', () => {
  it('serializes exactly the allowed keys in a fixed order', () => {
    const canonical = canonicalizePublicTrackingView(BASE);
    expect(canonical.startsWith('{"trackingNumber":')).toBe(true);
    const parsed = JSON.parse(canonical) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual([
      'trackingNumber',
      'status',
      'serviceLevel',
      'origin',
      'destination',
      'estimatedDeliveryAt',
      'deliveredAt',
      'lastUpdatedAt',
      'events',
    ]);
    expect(Object.keys(parsed.origin as object)).toEqual([
      'city',
      'stateOrProvince',
      'countryCode',
    ]);
  });

  it('retains explicit null values', () => {
    expect(canonicalizePublicTrackingView(BASE)).toContain('"estimatedDeliveryAt":null');
    expect(canonicalizePublicTrackingView(BASE)).toContain('"deliveredAt":null');
  });

  it('includes courierLocation only when present', () => {
    expect(canonicalizePublicTrackingView(BASE)).not.toContain('courierLocation');
    const withLocation: PublicTrackingView = {
      ...BASE,
      courierLocation: {
        latitude: 30.27,
        longitude: -97.74,
        recordedAt: '2026-06-30T05:00:00.000Z',
      },
    };
    const canonical = canonicalizePublicTrackingView(withLocation);
    expect(canonical).toContain('"courierLocation"');
    expect(Object.keys(JSON.parse(canonical).courierLocation as object)).toEqual([
      'latitude',
      'longitude',
      'recordedAt',
    ]);
  });

  it('ignores source key order of the input object', () => {
    const reordered = {
      events: BASE.events,
      status: BASE.status,
      destination: BASE.destination,
      trackingNumber: BASE.trackingNumber,
      origin: BASE.origin,
      lastUpdatedAt: BASE.lastUpdatedAt,
      deliveredAt: BASE.deliveredAt,
      estimatedDeliveryAt: BASE.estimatedDeliveryAt,
      serviceLevel: BASE.serviceLevel,
    } as PublicTrackingView;
    expect(canonicalizePublicTrackingView(reordered)).toBe(canonicalizePublicTrackingView(BASE));
  });
});

describe('publicTrackingEtag', () => {
  it('is a quoted base64url SHA-256 digest', () => {
    const etag = publicTrackingEtag(BASE);
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{43}"$/);
  });

  it('is equal for byte-equivalent views', () => {
    expect(publicTrackingEtag(BASE)).toBe(publicTrackingEtag({ ...BASE }));
  });

  it.each([
    ['status', { status: 'DELIVERED' }],
    ['serviceLevel', { serviceLevel: 'EXPRESS' }],
    ['trackingNumber', { trackingNumber: 'ORB-ZZZZZZZZZZZZ' }],
    ['lastUpdatedAt', { lastUpdatedAt: '2026-07-01T00:00:01.000Z' }],
    ['deliveredAt from null', { deliveredAt: '2026-07-01T00:00:00.000Z' }],
    ['origin city', { origin: { ...BASE.origin, city: 'Houston' } }],
    ['no events', { events: [] }],
  ])('changes when %s changes', (_label, patch) => {
    expect(publicTrackingEtag({ ...BASE, ...patch } as PublicTrackingView)).not.toBe(
      publicTrackingEtag(BASE),
    );
  });

  it('changes when event order changes', () => {
    const reversed: PublicTrackingView = { ...BASE, events: [...BASE.events].reverse() };
    expect(publicTrackingEtag(reversed)).not.toBe(publicTrackingEtag(BASE));
  });

  it('changes when courierLocation presence changes', () => {
    const withLocation: PublicTrackingView = {
      ...BASE,
      courierLocation: {
        latitude: 30.27,
        longitude: -97.74,
        recordedAt: '2026-06-30T05:00:00.000Z',
      },
    };
    expect(publicTrackingEtag(withLocation)).not.toBe(publicTrackingEtag(BASE));
  });

  it('changes when a courierLocation value changes', () => {
    const a: PublicTrackingView = {
      ...BASE,
      courierLocation: {
        latitude: 30.27,
        longitude: -97.74,
        recordedAt: '2026-06-30T05:00:00.000Z',
      },
    };
    const b: PublicTrackingView = {
      ...BASE,
      courierLocation: {
        latitude: 30.28,
        longitude: -97.74,
        recordedAt: '2026-06-30T05:00:00.000Z',
      },
    };
    expect(publicTrackingEtag(a)).not.toBe(publicTrackingEtag(b));
  });

  it('is unaffected by envelope metadata', () => {
    // The digest is computed from the view only; no requestId or timestamp.
    const canonical = canonicalizePublicTrackingView(BASE);
    expect(canonical).not.toContain('requestId');
    expect(canonical).not.toContain('timestamp');
    expect(canonical).not.toContain('success');
  });
});

describe('ifNoneMatchMatches', () => {
  const etag = publicTrackingEtag(BASE);

  it('matches an exact single validator', () => {
    expect(ifNoneMatchMatches(etag, etag)).toBe(true);
  });

  it('matches a complete comma-separated member', () => {
    expect(ifNoneMatchMatches(`"other", ${etag}, "more"`, etag)).toBe(true);
    expect(ifNoneMatchMatches(`${etag},"x"`, etag)).toBe(true);
  });

  it('matches the wildcard', () => {
    expect(ifNoneMatchMatches('*', etag)).toBe(true);
    expect(ifNoneMatchMatches('"x", *', etag)).toBe(true);
  });

  it('does not match an absent, different, partial, or weak validator', () => {
    expect(ifNoneMatchMatches(undefined, etag)).toBe(false);
    expect(ifNoneMatchMatches('"different"', etag)).toBe(false);
    expect(ifNoneMatchMatches(etag.slice(1, -1), etag)).toBe(false);
    expect(ifNoneMatchMatches(etag.slice(0, 10), etag)).toBe(false);
    expect(ifNoneMatchMatches(`W/${etag}`, etag)).toBe(false);
    expect(ifNoneMatchMatches('', etag)).toBe(false);
  });
});
