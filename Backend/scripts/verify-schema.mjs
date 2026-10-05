/**
 * Verify that a target database carries the schema objects the committed
 * migrations are expected to create. Reads DATABASE_URL from the environment
 * (or Backend/.env, which Prisma loads automatically).
 *
 *   node scripts/verify-schema.mjs
 */
import { PrismaClient } from '@prisma/client';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Prisma Client, unlike the Prisma CLI, does not read `.env`. Load it here so
// the script works from the same configuration the CLI uses.
if (!process.env.DATABASE_URL) {
  const envPath = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split('\n')) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  }
}
if (!process.env.DATABASE_URL) {
  console.error('verify: DATABASE_URL is not set and Backend/.env does not define it.');
  process.exit(2);
}

const EXPECTED = { tables: 12, enums: 9, checks: 52, fks: 20, triggers: 7 };

const prisma = new PrismaClient();

try {
  const [counts] = await prisma.$queryRaw`
    SELECT
      (SELECT count(*) FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS tables,
      (SELECT count(*) FROM pg_type t
         JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE t.typtype = 'e' AND n.nspname = 'public') AS enums,
      (SELECT count(*) FROM pg_constraint
         WHERE contype = 'c' AND connamespace = 'public'::regnamespace) AS checks,
      (SELECT count(*) FROM pg_constraint
         WHERE contype = 'f' AND connamespace = 'public'::regnamespace) AS fks,
      (SELECT count(*) FROM pg_trigger tg
         JOIN pg_class c ON c.oid = tg.tgrelid
         WHERE NOT tg.tgisinternal
           AND c.relnamespace = 'public'::regnamespace) AS triggers,
      (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public') AS indexes
  `;

  const [{ version }] = await prisma.$queryRaw`SELECT version()`;
  const [{ applied }] = await prisma.$queryRaw`
    SELECT count(*)::int AS applied FROM "_prisma_migrations" WHERE finished_at IS NOT NULL
  `;

  const actual = Object.fromEntries(
    Object.entries(counts).map(([key, value]) => [key, Number(value)]),
  );

  console.log(`\npostgres: ${String(version).split(' ').slice(0, 2).join(' ')}`);
  console.log(`migrations applied: ${applied}\n`);

  let failures = 0;
  for (const [key, expected] of Object.entries(EXPECTED)) {
    const ok = actual[key] === expected;
    if (!ok) failures += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${key}: ${actual[key]} (expected ${expected})`);
  }
  console.log(`     indexes: ${actual.indexes}`);

  // The partial unique index that enforces one active assignment per shipment
  // is the invariant most easily lost in a migration port.
  const [{ present }] = await prisma.$queryRaw`
    SELECT count(*)::int AS present FROM pg_indexes
     WHERE schemaname = 'public'
       AND indexname = 'assignments_one_active_per_shipment_uq'
  `;
  const partialOk = present === 1;
  if (!partialOk) failures += 1;
  console.log(`${partialOk ? 'ok  ' : 'FAIL'} partial unique index on active assignments`);

  console.log(failures === 0 ? '\nschema verified' : `\n${failures} check(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
} finally {
  await prisma.$disconnect();
}
