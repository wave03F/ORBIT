import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { ApplicationError } from '../common/errors/application-error';
import type { Clock } from '../common/ports/clock.port';
import type { ReadinessProbe, ReadinessResult } from './readiness-probe.port';

const clock: Clock = {
  now: () => new Date('2026-01-01T00:00:00.000Z'),
  monotonicMilliseconds: () => 0,
};

function controllerWith(result: ReadinessResult): HealthController {
  const probe: ReadinessProbe = { check: () => Promise.resolve(result) };
  return new HealthController(new HealthService(clock, probe));
}

describe('HealthController', () => {
  it('returns liveness alive', () => {
    const controller = controllerWith({ ready: false, database: 'down' });
    expect(controller.liveness().status).toBe('alive');
  });

  it('returns ready when the database is up', async () => {
    const controller = controllerWith({ ready: true, database: 'up' });
    await expect(controller.readiness()).resolves.toEqual({ status: 'ready', database: 'up' });
  });

  it('throws DATABASE_UNAVAILABLE when down', async () => {
    const controller = controllerWith({ ready: false, database: 'down' });
    await expect(controller.readiness()).rejects.toBeInstanceOf(ApplicationError);
    await controller.readiness().catch((e: ApplicationError) => {
      expect(e.code).toBe('DATABASE_UNAVAILABLE');
      expect(e.httpStatus).toBe(503);
    });
  });

  it('reports migration_pending in the details', async () => {
    const controller = controllerWith({ ready: false, database: 'migration_pending' });
    await controller.readiness().catch((e: ApplicationError) => {
      expect(e.details?.[0]?.message).toBe('migration_pending');
    });
  });
});
