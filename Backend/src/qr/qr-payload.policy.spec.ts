import {
  canonicalQrPayload,
  extractCanonicalTrackingNumber,
  MAX_QR_PAYLOAD_LENGTH,
} from './qr-payload.policy';

const BASE = 'https://track.orbit.test';
const TRACKING = 'ORB-ABC123XYZ789';

describe('canonicalQrPayload', () => {
  it('is exactly the base URL, one slash, and the tracking number', () => {
    expect(canonicalQrPayload(BASE, TRACKING)).toBe(`${BASE}/${TRACKING}`);
  });

  it('supports a base URL with a path prefix', () => {
    expect(canonicalQrPayload('https://a.test/track', TRACKING)).toBe(
      `https://a.test/track/${TRACKING}`,
    );
  });

  it('rejects a payload longer than the maximum', () => {
    const longBase = `https://${'a'.repeat(MAX_QR_PAYLOAD_LENGTH)}.test`;
    expect(() => canonicalQrPayload(longBase, TRACKING)).toThrow();
  });

  it('excludes identity, contact, coordinate, and token material', () => {
    const payload = canonicalQrPayload(BASE, TRACKING);
    // No email, no UUID, no decimal coordinate, and exactly one path segment.
    expect(payload).not.toMatch(/@/);
    expect(payload).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
    expect(payload).not.toMatch(/-?\d+\.\d+/);
    expect(payload.split('/')).toHaveLength(4);
  });
});

describe('extractCanonicalTrackingNumber', () => {
  it('recovers the tracking number from the canonical payload', () => {
    expect(extractCanonicalTrackingNumber(BASE, `${BASE}/${TRACKING}`)).toBe(TRACKING);
  });

  it.each([
    ['empty', ''],
    ['foreign origin', `https://evil.test/${TRACKING}`],
    ['http scheme', `http://track.orbit.test/${TRACKING}`],
    ['explicit port', `https://track.orbit.test:443/${TRACKING}`],
    ['credentials', `https://u:p@track.orbit.test/${TRACKING}`],
    ['wrong path', `${BASE}/track/${TRACKING}`],
    ['no path', BASE],
    ['missing separator', `${BASE}${TRACKING}`],
    ['double separator', `${BASE}//${TRACKING}`],
    ['query string', `${BASE}/${TRACKING}?a=1`],
    ['fragment', `${BASE}/${TRACKING}#x`],
    ['trailing slash', `${BASE}/${TRACKING}/`],
    ['trailing space', `${BASE}/${TRACKING} `],
    ['leading space', ` ${BASE}/${TRACKING}`],
    ['lowercase tracking', `${BASE}/orb-abc123xyz789`],
    ['percent-encoded separator', `${BASE}%2F${TRACKING}`],
    ['percent-encoded tracking', `${BASE}/ORB%2DABC123XYZ789`],
    ['short tracking', `${BASE}/ORB-ABC123`],
    ['long tracking', `${BASE}/ORB-ABC123XYZ7890`],
    ['wrong prefix', `${BASE}/XRB-ABC123XYZ789`],
    ['unicode lookalike', `${BASE}/ORB-ABC123XYZ78\u0039 `],
    ['embedded newline', `${BASE}/${TRACKING}\n`],
    ['uppercase scheme', `HTTPS://track.orbit.test/${TRACKING}`],
    ['relative path', `/${TRACKING}`],
    ['javascript scheme', `javascript:alert(1)`],
    ['data scheme', `data:text/plain,${TRACKING}`],
  ])('rejects a %s payload', (_label, payload) => {
    expect(extractCanonicalTrackingNumber(BASE, payload)).toBeNull();
  });

  it('rejects an oversized payload without scanning it', () => {
    const oversized = `${BASE}/${'A'.repeat(MAX_QR_PAYLOAD_LENGTH)}`;
    expect(extractCanonicalTrackingNumber(BASE, oversized)).toBeNull();
  });

  it('accepts the canonical payload for a path-prefixed base URL only', () => {
    const base = 'https://a.test/track';
    expect(extractCanonicalTrackingNumber(base, `${base}/${TRACKING}`)).toBe(TRACKING);
    expect(extractCanonicalTrackingNumber(base, `https://a.test/${TRACKING}`)).toBeNull();
  });

  it('is a stateless check that can run repeatedly', () => {
    for (let i = 0; i < 5; i += 1) {
      expect(extractCanonicalTrackingNumber(BASE, `${BASE}/${TRACKING}`)).toBe(TRACKING);
    }
  });
});
