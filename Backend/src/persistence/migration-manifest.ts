import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface MigrationManifestEntry {
  id: string;
  checksum: string;
}

/**
 * Load the committed migration manifest. The readiness probe compares this
 * against applied `_prisma_migrations` rows (Requirement 1.3.18). Searches a
 * few candidate paths so it works from both src and compiled output.
 */
export function loadMigrationManifest(): MigrationManifestEntry[] {
  const candidates = [
    join(__dirname, '..', '..', 'prisma', 'migrations', 'manifest.json'),
    join(process.cwd(), 'prisma', 'migrations', 'manifest.json'),
  ];
  for (const path of candidates) {
    try {
      const raw = readFileSync(path, 'utf8');
      const parsed = JSON.parse(raw) as MigrationManifestEntry[];
      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // try next candidate
    }
  }
  return [];
}
