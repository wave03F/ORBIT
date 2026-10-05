import { HealthService } from './health.service';
import type { Clock } from '../common/ports/clock.port';
import type { ReadinessProbe, ReadinessResult } from './readiness-probe.port';

const fixedClock: Clock = {
  now: () => new Date('2026-01-01T00:00:00.000Z'),
  monotonicMilliseconds: () => 0,
};

function makeProbe(result: ReadinessResult): ReadinessProbe {
  return { check: () => Promise.resolve(result) };
}

describe('HealthService', () => {
  it('returns an alive liveness view without querying dependencies', () => {
    const service = new HealthService(fixedClock, makeProbe({ ready: false, database: 'down' }));
    const view = service.liveness();
    expect(view.status).toBe('alive');
    expect(view.timestamp).toBe('2026-01-01T00:00:00.000Z');
    expect(view.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(view.uptimeSeconds)).toBe(true);
    expect(typeof view.version).toBe('string');
  });

  it('returns a ready view when the database is up', async () => {
    const service = new HealthService(fixedClock, makeProbe({ ready: true, database: 'up' }));
    const result = await service.readiness();
    expect(result).toEqual({ ok: true, view: { status: 'ready', database: 'up' } });
  });

  it('reports down when the database is unreachable', async () => {
    const service = new HealthService(fixedClock, makeProbe({ ready: false, database: 'down' }));
    const result = await service.readiness();
    expect(result).toEqual({ ok: false, database: 'down' });
  });

  it('reports migration_pending when migrations are pending', async () => {
    const service = new HealthService(
      fixedClock,
      makeProbe({ ready: false, database: 'migration_pending' }),
    );
    const result = await service.readiness();
    expect(result).toEqual({ ok: false, database: 'migration_pending' });
  });
});
