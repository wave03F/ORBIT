/**
 * Discover which regional Supabase pooler endpoint serves a project.
 *
 * The pooler hostname prefix (`aws-0`, `aws-1`, …) depends on when and where
 * the project was provisioned and cannot be derived from the project ref, so
 * each candidate is probed with a real connection. The pooler is tenant-aware
 * through the `postgres.<ref>` username, so the wrong regional endpoint fails
 * with a tenant error rather than connecting to someone else's database.
 *
 * The password is read from PROBE_PASSWORD and is never printed.
 *
 *   node scripts/probe-supabase-host.mjs <project-ref> <region> [port]
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { encodePassword } from './db-url.mjs';

const backendRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const [ref, region, portArg] = process.argv.slice(2);
const port = portArg ?? '5432';
const password = process.env.PROBE_PASSWORD;

if (!ref || !region || !password) {
  console.error('usage: PROBE_PASSWORD=<pw> node scripts/probe-supabase-host.mjs <ref> <region> [port]');
  process.exit(2);
}

const encoded = encodePassword(password);
const candidates = [
  `aws-0-${region}.pooler.supabase.com`,
  `aws-1-${region}.pooler.supabase.com`,
];

const probePath = join(backendRoot, '.env.probe');
let found = null;

for (const host of candidates) {
  const url = `postgresql://postgres.${ref}:${encoded}@${host}:${port}/postgres`;
  writeFileSync(probePath, `DATABASE_URL=${url}\n`, 'utf8');

  const result = spawnSync(
    'pnpm',
    ['exec', 'prisma', 'db', 'execute', '--stdin', '--schema', 'prisma/schema.prisma'],
    {
      cwd: backendRoot,
      input: 'SELECT 1;',
      encoding: 'utf8',
      shell: process.platform === 'win32',
      env: { ...process.env, DATABASE_URL: url },
    },
  );

  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  // Never echo the URL: redact anything that looks like credentials.
  const safe = output.replaceAll(encoded, '***').replaceAll(password, '***');

  if (result.status === 0) {
    console.log(`ok   ${host}:${port}`);
    found = host;
    break;
  }

  const reason = /Tenant or user not found/i.test(safe)
    ? 'tenant not served here'
    : /P1001|ENOTFOUND|ETIMEDOUT/i.test(safe)
      ? 'unreachable'
      : /P1000/i.test(safe)
        ? 'reached, but authentication failed'
        : 'failed';
  console.log(`no   ${host}:${port} — ${reason}`);
  if (process.env.PROBE_VERBOSE === 'true') {
    console.log(
      safe
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .slice(0, 8)
        .map((line) => `     | ${line.trim()}`)
        .join('\n'),
    );
  }
  if (reason === 'reached, but authentication failed') {
    // The endpoint is correct; the credential is not.
    found = host;
    console.log('     endpoint is correct; check the password.');
    break;
  }
}

rmSync(probePath, { force: true });

if (!found) {
  console.log('\nnone of the candidates responded. Copy the exact host from the dashboard.');
  process.exit(1);
}
console.log(`\nhost=${found}`);
