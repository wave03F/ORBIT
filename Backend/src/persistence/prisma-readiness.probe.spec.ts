const loadManifestMock = jest.fn();

jest.mock('./migration-manifest', () => ({
  loadMigrationManifest: () => loadManifestMock(),
}));

import { PrismaReadinessProbe } from './prisma-readiness.probe';
import type { PrismaService } from './prisma.service';

interface AppliedRow {
  migration_name: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
}

/**
 * $queryRaw is a tagged template. The probe calls it twice: first `SELECT 1`,
 * then the `_prisma_migrations` selection. We dispatch on call order.
 */
function fakePrisma(options: {
  selectOne?: () => Promise<unknown>;
  applied?: AppliedRow[] | (() => Promise<AppliedRow[]>);
}): PrismaService {
  let call = 0;
  const queryRaw = (..._args: unknown[]): Promise<unknown> => {
    call += 1;
    if (call === 1) {
      return options.selectOne ? options.selectOne() : Promise.resolve([{ '?column?': 1 }]);
    }
    const applied = options.applied ?? [];
    return typeof applied === 'function' ? applied() : Promise.resolve(applied);
  };
  return { $queryRaw: queryRaw } as unknown as PrismaService;
}

const COMPLETE = (name: string): AppliedRow => ({
  migration_name: name,
  finished_at: new Date('2026-01-01T00:00:00Z'),
  rolled_back_at: null,
});

describe('PrismaReadinessProbe', () => {
  beforeEach(() => {
    loadManifestMock.mockReset();
  });

  it('returns up when all manifest migrations are applied and complete', async () => {
    loadManifestMock.mockReturnValue([
      { id: 'm1', checksum: 'c1' },
      { id: 'm2', checksum: 'c2' },
    ]);
    const prisma = fakePrisma({ applied: [COMPLETE('m1'), COMPLETE('m2')] });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: true, database: 'up' });
  });

  it('returns migration_pending when a manifest migration is missing', async () => {
    loadManifestMock.mockReturnValue([
      { id: 'm1', checksum: 'c1' },
      { id: 'm2', checksum: 'c2' },
    ]);
    const prisma = fakePrisma({ applied: [COMPLETE('m1')] });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: false, database: 'migration_pending' });
  });

  it('treats an unfinished migration as not applied (migration_pending)', async () => {
    loadManifestMock.mockReturnValue([{ id: 'm1', checksum: 'c1' }]);
    const prisma = fakePrisma({
      applied: [{ migration_name: 'm1', finished_at: null, rolled_back_at: null }],
    });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: false, database: 'migration_pending' });
  });

  it('treats a rolled-back migration as not applied (migration_pending)', async () => {
    loadManifestMock.mockReturnValue([{ id: 'm1', checksum: 'c1' }]);
    const prisma = fakePrisma({
      applied: [{ migration_name: 'm1', finished_at: new Date(), rolled_back_at: new Date() }],
    });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: false, database: 'migration_pending' });
  });

  it('returns up with an empty manifest (nothing required)', async () => {
    loadManifestMock.mockReturnValue([]);
    const prisma = fakePrisma({ applied: [] });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: true, database: 'up' });
  });

  it('returns down when the SELECT 1 probe rejects', async () => {
    loadManifestMock.mockReturnValue([]);
    const prisma = fakePrisma({ selectOne: () => Promise.reject(new Error('db down')) });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: false, database: 'down' });
  });

  it('returns down when the migrations query rejects', async () => {
    loadManifestMock.mockReturnValue([{ id: 'm1', checksum: 'c1' }]);
    const prisma = fakePrisma({ applied: () => Promise.reject(new Error('table missing')) });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: false, database: 'down' });
  });

  it('returns down when the probe rejects with a non-Error value', async () => {
    loadManifestMock.mockReturnValue([]);
    // Rejecting with a non-Error exercises the `new Error(...)` normalization branch.
    const prisma = fakePrisma({ selectOne: () => Promise.reject('string failure') });
    const probe = new PrismaReadinessProbe(prisma);
    await expect(probe.check()).resolves.toEqual({ ready: false, database: 'down' });
  });

  it('returns down when the probe exceeds the readiness deadline', async () => {
    jest.useFakeTimers();
    loadManifestMock.mockReturnValue([]);
    // SELECT 1 never resolves, forcing the 2000ms deadline to fire.
    const prisma = fakePrisma({ selectOne: () => new Promise<unknown>(() => undefined) });
    const probe = new PrismaReadinessProbe(prisma);
    const resultPromise = probe.check();
    await jest.advanceTimersByTimeAsync(2000);
    await expect(resultPromise).resolves.toEqual({ ready: false, database: 'down' });
    jest.useRealTimers();
  });
});
