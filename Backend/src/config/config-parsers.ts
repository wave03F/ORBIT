/**
 * Pure parsing helpers for configuration. Each returns a value or throws a
 * message string (field name is attached by the caller). Messages never
 * include the supplied value for secret/URL fields.
 */

export function parseIntInRange(
  raw: string | undefined,
  opts: { min: number; max: number; defaultValue?: number },
): number {
  if (raw === undefined || raw === '') {
    if (opts.defaultValue !== undefined) {
      return opts.defaultValue;
    }
    throw `required integer from ${opts.min} through ${opts.max} is missing`;
  }
  // Only accept a base-10 integer with no extra characters.
  if (!/^-?\d+$/.test(raw)) {
    throw `must be a base-10 integer from ${opts.min} through ${opts.max}`;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < opts.min || parsed > opts.max) {
    throw `must be a base-10 integer from ${opts.min} through ${opts.max}`;
  }
  return parsed;
}

export function parseBoolean(raw: string | undefined, opts: { defaultValue?: boolean }): boolean {
  if (raw === undefined || raw === '') {
    if (opts.defaultValue !== undefined) {
      return opts.defaultValue;
    }
    throw `required boolean (true or false) is missing`;
  }
  if (raw === 'true') {
    return true;
  }
  if (raw === 'false') {
    return false;
  }
  throw `must be exactly "true" or "false"`;
}

export function parseEnum<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  opts: { defaultValue?: T },
): T {
  if (raw === undefined || raw === '') {
    if (opts.defaultValue !== undefined) {
      return opts.defaultValue;
    }
    throw `required value is missing; allowed values: ${allowed.join(', ')}`;
  }
  if ((allowed as readonly string[]).includes(raw)) {
    return raw as T;
  }
  throw `must be one of: ${allowed.join(', ')}`;
}

/**
 * Validate an absolute http/https URL with no credentials, query, or fragment.
 * `allowPath` controls whether a non-root path is permitted. Returns the
 * normalized origin+path. Error messages never include the supplied URL.
 */
export function parseHttpUrl(
  raw: string | undefined,
  opts: { allowPath: boolean; required: boolean },
): string | undefined {
  if (raw === undefined || raw === '') {
    if (!opts.required) {
      return undefined;
    }
    throw `required absolute http or https URL is missing`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw `must be a valid absolute URL`;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw `must use the http or https scheme`;
  }
  if (url.username !== '' || url.password !== '') {
    throw `must not contain credentials`;
  }
  if (url.search !== '') {
    throw `must not contain a query string`;
  }
  if (url.hash !== '') {
    throw `must not contain a fragment`;
  }
  if (!opts.allowPath && url.pathname !== '/' && url.pathname !== '') {
    throw `must not contain a path`;
  }
  return url.toString();
}

/**
 * Parse a comma-separated list of distinct absolute http/https origins with no
 * path, query, fragment, credentials, or wildcard (Requirement 1.2.8).
 */
export function parseCorsOrigins(raw: string | undefined): ReadonlySet<string> {
  if (raw === undefined || raw.trim() === '') {
    throw `must contain one or more comma-separated absolute http or https origins`;
  }
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    throw `must contain at least one origin`;
  }
  const origins = new Set<string>();
  for (const part of parts) {
    if (part.includes('*')) {
      throw `must not contain a wildcard origin`;
    }
    let url: URL;
    try {
      url = new URL(part);
    } catch {
      throw `contains an invalid origin`;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw `origins must use the http or https scheme`;
    }
    if (url.username !== '' || url.password !== '') {
      throw `origins must not contain credentials`;
    }
    if (url.search !== '' || url.hash !== '') {
      throw `origins must not contain a query or fragment`;
    }
    if (url.pathname !== '/' && url.pathname !== '') {
      throw `origins must not contain a path`;
    }
    const origin = url.origin;
    if (origins.has(origin)) {
      throw `must not contain duplicate origins`;
    }
    origins.add(origin);
  }
  return origins;
}

/**
 * Normalize a public tracking base URL: validate as a credential/query/
 * fragment-free http(s) URL and collapse exactly one trailing slash to zero.
 */
export function normalizePublicTrackingBaseUrl(raw: string | undefined): string {
  const parsed = parseHttpUrl(raw, { allowPath: true, required: true });
  // parseHttpUrl guarantees a defined value when required.
  const value = parsed as string;
  // URL.toString() always appends a trailing slash for root; strip exactly one.
  return value.endsWith('/') ? value.slice(0, -1) : value;
}
