import type { Request } from 'express';

/**
 * Decide whether the request was **externally observed** over HTTPS
 * (Requirements 3.3.14, 3.3.15).
 *
 * `X-Forwarded-Proto` is attacker-controlled on a directly exposed listener:
 * any client can send it. It is therefore consulted only when the deployment
 * declares a trusted terminator through `TRUST_PROXY`. Without that
 * declaration only the real transport counts, so a plain-HTTP request cannot
 * claim to be HTTPS and bypass the production credential rejection.
 *
 * Only the leftmost value is read, because a proxy chain appends to the right
 * and the leftmost entry is the protocol the client actually used at the edge.
 */
export function isExternallyHttps(req: Request, trustProxy: boolean): boolean {
  if (req.secure) {
    return true;
  }
  if (!trustProxy) {
    return false;
  }
  const header = req.headers['x-forwarded-proto'];
  const raw = Array.isArray(header) ? header[0] : header;
  return raw?.split(',')[0]?.trim().toLowerCase() === 'https';
}
