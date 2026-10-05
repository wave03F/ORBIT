/**
 * Pure helpers for building a pooled-PostgreSQL connection environment.
 *
 * Kept free of I/O so the behaviour that actually breaks deployments — password
 * encoding and endpoint validation — can be exercised directly.
 */

export const PASSWORD_PLACEHOLDERS = [
  '[YOUR-PASSWORD]',
  '[YOUR_PASSWORD]',
  'YOUR-PASSWORD',
  '<password>',
];

/**
 * Encode a password for the userinfo component of a URL.
 *
 * `encodeURIComponent` already handles the characters that matter most — `%`
 * becomes `%25` and `?` becomes `%3F`, and an unencoded `?` is what makes a URL
 * parser treat the rest of the string as a query, silently changing host and
 * port. It leaves `!'()*` alone; those are legal in userinfo but are encoded
 * here too so the result is safe to paste into shells and compose files.
 */
export function encodePassword(raw) {
  return encodeURIComponent(raw).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Substitute an already-encoded password into a dashboard-copied string. */
export function applyPassword(template, encodedPassword) {
  for (const placeholder of PASSWORD_PLACEHOLDERS) {
    if (template.includes(placeholder)) {
      return template.replace(placeholder, encodedPassword);
    }
  }
  const match = /^(\w+:\/\/[^:/@]+:)([^@]*)(@.+)$/.exec(template);
  if (!match) {
    throw new Error(
      'Could not locate the password in the connection string. Paste it exactly as the dashboard shows it, keeping [YOUR-PASSWORD].',
    );
  }
  return `${match[1]}${encodedPassword}${match[3]}`;
}

/** Host, port, and database of a connection URL. Throws when unparseable. */
export function describe(url) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: parsed.port,
    database: parsed.pathname.replace(/^\//, ''),
  };
}

/**
 * A transaction-mode pooler cannot reuse prepared statements across checkouts,
 * so Prisma has to be told to stop creating them.
 */
export function normalizeRuntimeUrl(url) {
  const { port } = describe(url);
  if (port !== '6543' || /[?&]pgbouncer=true\b/.test(url)) {
    return { url, changed: false };
  }
  return {
    url: url + (url.includes('?') ? '&' : '?') + 'pgbouncer=true',
    changed: true,
  };
}

/**
 * Reject endpoints that cannot serve migrations.
 *
 * Returns a list of problems; empty means usable.
 */
export function validateMigrationEndpoint(url) {
  const problems = [];
  const { host, port } = describe(url);

  if (port === '6543') {
    problems.push(
      'Port 6543 is the transaction pooler. `prisma migrate deploy` takes a session-level advisory lock that it cannot hold; use the session endpoint on port 5432.',
    );
  }
  if (/^db\..*\.supabase\.co$/.test(host)) {
    problems.push(
      `${host} is the Supabase direct endpoint, which resolves to IPv6 only on the free plan and is unreachable from IPv4 hosts such as Render. Use the session pooler host.`,
    );
  }
  return problems;
}

/** Render the `.env` body. The caller is responsible for file permissions. */
export function renderEnvFile({ migrationUrl, runtimeUrl }) {
  return (
    [
      '# Written by scripts/setup-db-env.mjs. Contains credentials: never commit.',
      '# Ignored by .gitignore and .dockerignore.',
      '',
      '# Local migrations and local runs use the session endpoint, which supports',
      '# the session-level advisory lock that `prisma migrate deploy` requires.',
      `DATABASE_URL=${migrationUrl}`,
      `DIRECT_URL=${migrationUrl}`,
      '',
      '# Paste this value into the Render environment variable DATABASE_URL, and',
      '# the value above into DIRECT_URL. The container runs migrations over',
      '# DIRECT_URL and serves traffic over the pooled DATABASE_URL.',
      '#',
      '# Copy only what follows the "=" sign. Pasting a whole line makes the',
      '# value start with the variable name, which is not a valid URL.',
      `RENDER_DATABASE_URL=${runtimeUrl}`,
    ].join('\n') + '\n'
  );
}
