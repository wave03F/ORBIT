/**
 * List or drop a stray database on the configured server.
 *
 * `prisma migrate deploy` creates the target database when it does not exist.
 * A typo in the connection URL therefore produces a complete but orphaned
 * schema under the wrong name, which this script finds and removes.
 *
 *   node scripts/drop-database.mjs              # list databases
 *   node scripts/drop-database.mjs <name>       # drop one, with guards
 */
import { PrismaClient } from '@prisma/client';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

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
  console.error('drop: DATABASE_URL is not set and Backend/.env does not define it.');
  process.exit(2);
}

const target = process.argv[2];
const prisma = new PrismaClient();

try {
  const current = await prisma.$queryRaw`SELECT current_database() AS name`;
  const currentName = current[0].name;

  const databases = await prisma.$queryRaw`
    SELECT datname AS name, pg_size_pretty(pg_database_size(datname)) AS size
      FROM pg_database
     WHERE datistemplate = false
     ORDER BY datname
  `;

  console.log(`\nconnected to: ${currentName}\n`);
  for (const row of databases) {
    console.log(`  ${row.name === currentName ? '*' : ' '} ${row.name}  (${row.size})`);
  }

  if (!target) {
    console.log('\nPass a database name to drop it.');
    process.exit(0);
  }

  if (target === currentName) {
    console.error(
      `\ndrop: refusing to drop "${target}" because it is the database this connection uses.`,
    );
    process.exit(1);
  }
  if (!databases.some((row) => row.name === target)) {
    console.error(`\ndrop: "${target}" does not exist on this server.`);
    process.exit(1);
  }

  // PostgreSQL 13+ can evict remaining backends itself. This matters behind a
  // connection pooler, which re-establishes sessions faster than a manual
  // terminate-then-drop sequence can win the race.
  const quoted = `"${target.replace(/"/g, '""')}"`;
  try {
    await prisma.$executeRawUnsafe(`DROP DATABASE ${quoted} WITH (FORCE)`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const concise = /Message: `?([^`\n]+)/.exec(message)?.[1] ?? message.split('\n')[0];
    console.error(`\ndrop: could not drop "${target}": ${concise.trim()}`);
    console.error('drop: retry in a moment, or run this in the provider SQL editor:');
    console.error(`        DROP DATABASE ${quoted} WITH (FORCE);`);
    process.exit(1);
  }

  console.log(`\ndrop: dropped "${target}".`);
} finally {
  await prisma.$disconnect();
}
