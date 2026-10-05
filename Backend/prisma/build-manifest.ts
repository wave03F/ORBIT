import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Generate a committed migration manifest (Task 2.7). The manifest lists each
 * migration id and the SHA-256 checksum of its migration.sql. The readiness
 * probe compares this manifest against the applied `_prisma_migrations` rows
 * (Requirement 1.3.18) and the catalog verifier uses it as the source of
 * expected migrations.
 */

export interface MigrationManifestEntry {
  id: string;
  checksum: string;
}

const MIGRATIONS_DIR = join(__dirname, '..', 'prisma', 'migrations');
const MANIFEST_PATH = join(MIGRATIONS_DIR, 'manifest.json');

export function computeManifest(migrationsDir = MIGRATIONS_DIR): MigrationManifestEntry[] {
  const entries = readdirSync(migrationsDir)
    .filter((name) => {
      const full = join(migrationsDir, name);
      return statSync(full).isDirectory();
    })
    .sort();

  return entries.map((id) => {
    const sqlPath = join(migrationsDir, id, 'migration.sql');
    const sql = readFileSync(sqlPath);
    const checksum = createHash('sha256').update(sql).digest('hex');
    return { id, checksum };
  });
}

export function writeManifest(migrationsDir = MIGRATIONS_DIR, manifestPath = MANIFEST_PATH): void {
  const manifest = computeManifest(migrationsDir);
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  // eslint-disable-next-line no-console
  console.log(`Wrote ${manifest.length} migration(s) to ${manifestPath}`);
}

if (require.main === module) {
  writeManifest();
}
