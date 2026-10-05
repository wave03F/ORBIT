/**
 * Smoke-test a deployed ORBIT backend over HTTPS.
 *
 * Exercises the paths that only a real deployment can prove: TLS termination
 * with a trusted proxy, the production HTTPS requirement for credentialed
 * requests, readiness against the managed database, the redacted public view,
 * and an authorized Socket.IO handshake.
 *
 *   node scripts/smoke.mjs https://host [--seed-login]
 *
 * `--seed-login` authenticates as the demo admin using SEED_ADMIN_EMAIL and
 * SEED_ADMIN_PASSWORD from the environment or Backend/.env. Credentials are
 * never printed.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const backendRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!base) {
  console.error('usage: node scripts/smoke.mjs https://host [--seed-login]');
  process.exit(2);
}

const envPath = join(backendRoot, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }
}

let failures = 0;
function report(ok, label, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
}

async function get(path, init = {}) {
  const response = await fetch(`${base}${path}`, { redirect: 'manual', ...init });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, json, text };
}

console.log(`\nsmoke: ${base}\n`);

// Liveness and readiness. Readiness proves the managed database is reachable.
const live = await get('/api/v1/health');
report(live.status === 200, 'GET /api/v1/health', String(live.status));

const ready = await get('/api/v1/health/ready');
report(ready.status === 200, 'GET /api/v1/health/ready', String(ready.status));

// Documentation, enabled for staging.
const docs = await get('/api/docs');
report(
  docs.status === 200 && (docs.headers.get('content-type') ?? '').includes('text/html'),
  'GET /api/docs',
  String(docs.status),
);
const openapi = await get('/api/v1/openapi.json');
report(
  openapi.status === 200 && typeof openapi.json?.openapi === 'string',
  'GET /api/v1/openapi.json',
  openapi.json?.openapi ?? String(openapi.status),
);

// The redacted public projection for the seeded demo shipment.
const tracking = await get('/api/v1/public/tracking/ORB-DEMO00000001');
const view = tracking.json?.data;
report(tracking.status === 200 && view?.trackingNumber === 'ORB-DEMO00000001',
  'GET public tracking (seeded shipment)', String(tracking.status));
if (view) {
  const keys = Object.keys(view).sort().join(',');
  report(
    !/contactName|contactPhone|line1|postalCode|customerId/.test(JSON.stringify(view)),
    'public view excludes identity, contact, and street data',
  );
  report(
    typeof view.origin?.city === 'string' && view.origin.line1 === undefined,
    'public view is locality-level only',
    keys.slice(0, 60),
  );
  report(
    (tracking.headers.get('cache-control') ?? '') === 'public, max-age=30' &&
      /^"[A-Za-z0-9_-]+"$/.test(tracking.headers.get('etag') ?? ''),
    'public response carries a strong ETag and cache headers',
  );
  // Conditional request must produce a bodyless 304.
  const conditional = await get('/api/v1/public/tracking/ORB-DEMO00000001', {
    headers: { 'If-None-Match': tracking.headers.get('etag') ?? '' },
  });
  report(
    conditional.status === 304 && conditional.text.length === 0,
    'If-None-Match returns 304 with no body',
    String(conditional.status),
  );
}

// A malformed and an unknown tracking number must be indistinguishable.
const unknown = await get('/api/v1/public/tracking/ORB-ZZZZZZZZZZZZ');
const malformed = await get('/api/v1/public/tracking/not-a-tracking-number');
report(
  unknown.status === 404 &&
    malformed.status === 404 &&
    JSON.stringify(unknown.json?.error) === JSON.stringify(malformed.json?.error),
  'unknown and malformed tracking numbers return the identical 404',
);
report(
  (unknown.headers.get('cache-control') ?? '') === 'no-store' && !unknown.headers.get('etag'),
  '404 is no-store with no ETag',
);

// A protected route without a token.
const unauth = await get('/api/v1/users/me');
report(unauth.status === 401, 'protected route without a token returns 401', String(unauth.status));

// The optional AI feature is disabled, so the route short-circuits.
const ai = await fetch(
  `${base}/api/v1/ai/shipments/11111111-1111-4111-8111-111111111111/summary`,
  { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
);
report([401, 404].includes(ai.status), 'AI route is not open', String(ai.status));

if (process.argv.includes('--seed-login')) {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@orbit.local';
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    report(false, 'seed login', 'SEED_ADMIN_PASSWORD is not available');
  } else {
    const login = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await login.json().catch(() => undefined);
    const token = body?.data?.accessToken;
    report(login.status === 200 && typeof token === 'string', 'demo admin login', String(login.status));

    if (token) {
      // Credentialed requests work over real TLS without a forwarded-proto
      // header, which is what TRUST_PROXY plus Render's terminator provide.
      const me = await get('/api/v1/users/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      report(
        me.status === 200 && me.json?.data?.email === email,
        'authenticated REST read over TLS',
        String(me.status),
      );

      const admin = await get('/api/v1/admin/analytics/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      report(
        admin.status === 200 && Number.isInteger(admin.json?.data?.totalShipments),
        'ADMIN analytics',
        String(admin.status),
      );

      // One authorized Socket.IO handshake, and one that must be rejected.
      const { io } = await import('socket.io-client');
      const connect = (auth) =>
        new Promise((resolve) => {
          const socket = io(`${base}/tracking`, {
            auth,
            transports: ['websocket'],
            reconnection: false,
            timeout: 15000,
          });
          const done = (result) => {
            socket.close();
            resolve(result);
          };
          socket.on('connect', () => done({ ok: true }));
          socket.on('connect_error', (error) =>
            done({ ok: false, code: error.data?.code ?? error.message }),
          );
        });

      const authorized = await connect({ accessToken: token });
      report(authorized.ok, 'authorized Socket.IO handshake', authorized.code ?? '');
      const anonymous = await connect({});
      report(!anonymous.ok, 'anonymous Socket.IO handshake rejected', anonymous.code ?? '');
    }
  }
}

console.log(failures === 0 ? '\nsmoke: all checks passed' : `\nsmoke: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
