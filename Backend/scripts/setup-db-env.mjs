#!/usr/bin/env node
/**
 * Interactive setup for a managed PostgreSQL provider that fronts the database
 * with a connection pooler (Supabase in particular).
 *
 * Two things bite people here, and this script removes both:
 *
 *  1. A password containing `%`, `?`, `#`, `@`, `/`, or `:` breaks the
 *     connection URL. A `?` is the worst: the parser treats everything after it
 *     as a query string, so host and port silently change and Prisma reports
 *     `P1013 invalid port number` rather than anything about the password.
 *  2. `prisma migrate deploy` takes a session-level advisory lock, which a
 *     transaction-mode pooler cannot hold. Migrations must use the session
 *     endpoint while the running application uses the transaction endpoint.
 *
 * The password is read without echoing and is written only to `Backend/.env`,
 * which `.gitignore` and `.dockerignore` already exclude. It is never printed
 * and never passed on a command line.
 *
 *   node scripts/setup-db-env.mjs            # write .env
 *   node scripts/setup-db-env.mjs --migrate  # write .env, then apply migrations
 */
import { createInterface } from 'node:readline';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  applyPassword,
  describe,
  encodePassword,
  normalizeRuntimeUrl,
  renderEnvFile,
  validateMigrationEndpoint,
} from './db-url.mjs';

const backendRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(backendRoot, '.env');

function ask(query, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Echo nothing: even a masked length leaks information.
      rl._writeToOutput = function (chunk) {
        if (chunk.includes(query)) {
          rl.output.write(chunk);
        }
      };
    }
    rl.question(query, (value) => {
      rl.close();
      if (hidden) {
        process.stdout.write('\n');
      }
      resolve(value.trim());
    });
  });
}

function fail(message) {
  console.error(`\nsetup: ${message}`);
  process.exit(1);
}

async function main() {
  // Non-interactive mode for automation: every value comes from the
  // environment, so nothing is echoed and no prompt blocks.
  const fromEnv =
    process.env.DB_SESSION_URL !== undefined && process.env.DB_PASSWORD !== undefined;

  console.log('\nORBIT database environment setup');
  if (!fromEnv) {
    console.log('Copy the connection strings from your provider dashboard and keep the');
    console.log('[YOUR-PASSWORD] placeholder in them; the password is asked for separately.\n');
  }

  const sessionTemplate = fromEnv
    ? process.env.DB_SESSION_URL.trim()
    : await ask('1) SESSION pooler string (migrations, port 5432):\n   ');
  if (!sessionTemplate) {
    fail('the session pooler string is required.');
  }

  const transactionTemplate = fromEnv
    ? (process.env.DB_TRANSACTION_URL ?? '').trim()
    : await ask(
        '\n2) TRANSACTION pooler string (runtime, port 6543), blank to reuse the session one:\n   ',
      );

  const password = fromEnv
    ? process.env.DB_PASSWORD
    : await ask('\n3) Database password (not echoed): ', { hidden: true });
  if (!password) {
    fail('the password is required.');
  }

  const encoded = encodePassword(password);
  if (encoded !== password) {
    console.log('\nsetup: the password contains URL-reserved characters and was percent-encoded.');
  }

  let migrationUrl;
  let runtimeUrl;
  try {
    migrationUrl = applyPassword(sessionTemplate, encoded);
    runtimeUrl = transactionTemplate ? applyPassword(transactionTemplate, encoded) : migrationUrl;
  } catch (error) {
    fail(error.message);
  }

  let migrationInfo;
  let runtimeInfo;
  try {
    migrationInfo = describe(migrationUrl);
    const normalized = normalizeRuntimeUrl(runtimeUrl);
    if (normalized.changed) {
      console.log('setup: appended ?pgbouncer=true to the transaction pooler URL.');
    }
    runtimeUrl = normalized.url;
    runtimeInfo = describe(runtimeUrl);
  } catch {
    fail('the resulting URL does not parse. Check that the whole string was pasted.');
  }

  const problems = validateMigrationEndpoint(migrationUrl);
  if (problems.length > 0) {
    fail(problems.join('\n        '));
  }

  if (!fromEnv && existsSync(envPath) && readFileSync(envPath, 'utf8').trim().length > 0) {
    const overwrite = await ask('\nsetup: Backend/.env already exists. Overwrite? (yes/no) ');
    if (overwrite.toLowerCase() !== 'yes') {
      fail('aborted; nothing was written.');
    }
  }

  writeFileSync(envPath, renderEnvFile({ migrationUrl, runtimeUrl }), { encoding: 'utf8' });

  console.log('\nsetup: wrote Backend/.env');
  console.log(
    `  migrations -> ${migrationInfo.host}:${migrationInfo.port}/${migrationInfo.database}`,
  );
  console.log(`  runtime    -> ${runtimeInfo.host}:${runtimeInfo.port}/${runtimeInfo.database}`);

  if (!process.argv.includes('--migrate')) {
    console.log('\nNext: pnpm prisma:migrate:deploy');
    return;
  }

  // `prisma migrate deploy` CREATES the target database when it is absent, so a
  // typo in the database name silently produces a complete but orphaned schema
  // under the wrong name instead of an error. Verify the database exists first.
  console.log('\nsetup: checking that the target database exists');
  const probe = spawnSync(
    'pnpm',
    ['exec', 'prisma', 'db', 'execute', '--stdin', '--schema', 'prisma/schema.prisma'],
    {
      cwd: backendRoot,
      input: 'SELECT 1;',
      encoding: 'utf8',
      shell: process.platform === 'win32',
      env: { ...process.env, DATABASE_URL: migrationUrl },
    },
  );
  if (probe.status !== 0) {
    const output = `${probe.stdout ?? ''}${probe.stderr ?? ''}`.replaceAll(encoded, '***');
    const missing = /does not exist|P1003/i.test(output);
    fail(
      missing
        ? `database "${migrationInfo.database}" does not exist on ${migrationInfo.host}. ` +
            'Check the name for a typo: migrating would create it and leave an orphaned schema.'
        : `could not reach ${migrationInfo.host}:${migrationInfo.port}. ` +
            output.split('\n').find((line) => /Error|error:/.test(line))?.trim(),
    );
  }

  console.log('setup: applying migrations\n');
  const migrate = spawnSync('pnpm', ['prisma:migrate:deploy'], {
    cwd: backendRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (migrate.status !== 0) {
    fail('migration failed; see the output above.');
  }
  console.log('\nsetup: migrations applied.');
  console.log('Next: paste RENDER_DATABASE_URL from Backend/.env into Render as DATABASE_URL,');
  console.log('and DIRECT_URL from the same file into Render as DIRECT_URL.');
}

void main();
