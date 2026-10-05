import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Minimal, dependency-free HS256 JWT codec. The ORBIT token contract is fully
 * specified (fixed header, exact claim set, separate secrets per token type),
 * so a self-contained implementation keeps strict control over every claim and
 * the signature algorithm rather than relying on a permissive library default.
 *
 * Only HS256 is produced and only HS256 is accepted; the `alg` header is
 * verified so an attacker cannot downgrade to `none`.
 */

const HEADER = { alg: 'HS256', typ: 'JWT' } as const;
const ENCODED_HEADER = base64UrlEncode(Buffer.from(JSON.stringify(HEADER), 'utf8'));

export function base64UrlEncode(input: Buffer): string {
  return input.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): Buffer {
  const padLength = (4 - (input.length % 4)) % 4;
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLength);
  return Buffer.from(normalized, 'base64');
}

function sign(signingInput: string, secret: string): string {
  const mac = createHmac('sha256', secret).update(signingInput, 'utf8').digest();
  return base64UrlEncode(mac);
}

/** Encode a claims object into a signed compact JWS using the given secret. */
export function encodeJwt(claims: Record<string, unknown>, secret: string): string {
  const encodedPayload = base64UrlEncode(Buffer.from(JSON.stringify(claims), 'utf8'));
  const signingInput = `${ENCODED_HEADER}.${encodedPayload}`;
  const signature = sign(signingInput, secret);
  return `${signingInput}.${signature}`;
}

/** Thrown for every structural/signature failure; callers map to a stable code. */
export class JwtVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JwtVerificationError';
  }
}

/**
 * Verify the compact JWS structure, header algorithm, and HMAC signature using
 * the supplied secret, then return the parsed claims. Time and semantic claim
 * checks are performed by the higher-level verifier.
 */
export function decodeAndVerifyJwt(token: string, secret: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new JwtVerificationError('malformed token');
  }
  const [encodedHeader, encodedPayload, signature] = parts as [string, string, string];

  let header: unknown;
  try {
    header = JSON.parse(base64UrlDecode(encodedHeader).toString('utf8'));
  } catch {
    throw new JwtVerificationError('malformed header');
  }
  if (
    typeof header !== 'object' ||
    header === null ||
    (header as { alg?: unknown }).alg !== 'HS256' ||
    (header as { typ?: unknown }).typ !== 'JWT'
  ) {
    throw new JwtVerificationError('unsupported header');
  }

  const expectedSignature = sign(`${encodedHeader}.${encodedPayload}`, secret);
  const provided = Buffer.from(signature, 'utf8');
  const expected = Buffer.from(expectedSignature, 'utf8');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw new JwtVerificationError('invalid signature');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload).toString('utf8'));
  } catch {
    throw new JwtVerificationError('malformed payload');
  }
  if (typeof payload !== 'object' || payload === null) {
    throw new JwtVerificationError('malformed payload');
  }
  return payload as Record<string, unknown>;
}
