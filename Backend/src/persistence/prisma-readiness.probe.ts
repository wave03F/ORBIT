import { Injectable } from '@nestjs/common';
import { ReadinessProbe, ReadinessResult } from '../health/readiness-probe.port';
import { PrismaService } from './prisma.service';
import { loadMigrationManifest, MigrationManifestEntry } from './migration-manifest';

const READINESS_DEADLINE_MS = 2000;

interface AppliedMigration {
  migration_name: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
}

/**
 * PostgreSQL-backed readiness probe (Requirements 1.3.18-1.3.19). Races
 * `SELECT 1` plus a migration-manifest comparison against a 2000 ms deadline.
 * Returns `migration_pending` when applied migrations do not match the
 * committed manifest, otherwise `up` only when the database answers in time.
 */
@Injectable()
export class PrismaReadinessProbe implements ReadinessProbe {
  private readonly manifest: MigrationManifestEntry[];

  constructor(private readonly prisma: PrismaService) {
    this.manifest = loadMigrationManifest();
  }

  async check(): Promise<ReadinessResult> {
    try {
      return await withDeadline(this.probe(), READINESS_DEADLINE_MS);
    } catch {
      return { ready: false, database: 'down' };
    }
  }

  private async probe(): Promise<ReadinessResult> {
    await this.prisma.$queryRaw`SELECT 1`;

    const applied = await this.prisma.$queryRaw<AppliedMigration[]>`
      SELECT migration_name, finished_at, rolled_back_at
      FROM "_prisma_migrations"
    `;

    const appliedComplete = new Set(
      applied
        .filter((m) => m.finished_at !== null && m.rolled_back_at === null)
        .map((m) => m.migration_name),
    );

    for (const entry of this.manifest) {
      if (!appliedComplete.has(entry.id)) {
        return { ready: false, database: 'migration_pending' };
      }
    }

    return { ready: true, database: 'up' };
  }
}

function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('readiness deadline exceeded')), ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('readiness probe failed'));
      },
    );
  });
}
