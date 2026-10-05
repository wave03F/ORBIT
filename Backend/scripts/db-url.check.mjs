import {
  applyPassword,
  describe,
  encodePassword,
  normalizeRuntimeUrl,
  validateMigrationEndpoint,
} from './db-url.mjs';

let failures = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures += 1;
  }
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) {
    console.log(`     expected ${JSON.stringify(expected)}`);
    console.log(`     actual   ${JSON.stringify(actual)}`);
  }
}

// The exact password that broke the user's first attempt.
check('encodes % ? *', encodePassword('Wt-D%?N3*dVmX4'), 'Wt-D%25%3FN3%2AdVmX4');
check('encodes @ : / #', encodePassword('a@b:c/d#e'), 'a%40b%3Ac%2Fd%23e');
check('leaves plain alphanumerics alone', encodePassword('Abc123xyz'), 'Abc123xyz');

const sessionTemplate =
  'postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres';
const migrationUrl = applyPassword(sessionTemplate, encodePassword('Wt-D%?N3*dVmX4'));

check('substitutes the placeholder', migrationUrl.includes('%25%3FN3%2A'), true);
check('migration endpoint parses', describe(migrationUrl), {
  host: 'aws-0-ap-southeast-1.pooler.supabase.com',
  port: '5432',
  database: 'postgres',
});
check('session endpoint is accepted', validateMigrationEndpoint(migrationUrl), []);

// An unencoded password shifts the parsed port, which is the confusing failure.
const broken = sessionTemplate.replace('[YOUR-PASSWORD]', 'Wt-D%?N3*dVmX4');
let brokenPort = null;
try {
  brokenPort = describe(broken).port;
} catch {
  brokenPort = 'unparseable';
}
check('unencoded password corrupts the port', brokenPort !== '5432', true);

const transactionTemplate =
  'postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres';
const runtime = normalizeRuntimeUrl(applyPassword(transactionTemplate, 'pw'));
check('appends pgbouncer=true on 6543', runtime.url.endsWith('?pgbouncer=true'), true);
check('is idempotent', normalizeRuntimeUrl(runtime.url).changed, false);
check(
  'does not append on 5432',
  normalizeRuntimeUrl(applyPassword(sessionTemplate, 'pw')).changed,
  false,
);

check(
  'rejects the transaction pooler for migrations',
  validateMigrationEndpoint(applyPassword(transactionTemplate, 'pw')).length,
  1,
);
check(
  'rejects the IPv6-only direct endpoint',
  validateMigrationEndpoint(
    'postgresql://postgres:pw@db.nghxzsrbifuresoqirmj.supabase.co:5432/postgres',
  ).length,
  1,
);

// A string with no placeholder still works by position.
check(
  'substitutes without a placeholder',
  applyPassword('postgresql://user:oldpw@host:5432/db', 'NEW').includes(':NEW@'),
  true,
);

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
