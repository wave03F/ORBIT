import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Resolve the application version from package.json at module load. Falls back
 * to '0.0.0' if the file cannot be read (never throws at import time).
 */
function resolveVersion(): string {
  const candidates = [
    join(__dirname, '..', '..', 'package.json'),
    join(process.cwd(), 'package.json'),
  ];
  for (const path of candidates) {
    try {
      const raw = readFileSync(path, 'utf8');
      const parsed = JSON.parse(raw) as { version?: unknown };
      if (typeof parsed.version === 'string' && parsed.version.length > 0) {
        return parsed.version;
      }
    } catch {
      // try next candidate
    }
  }
  return '0.0.0';
}

export const APP_VERSION = resolveVersion();
