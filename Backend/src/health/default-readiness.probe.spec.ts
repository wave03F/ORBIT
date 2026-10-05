import { DefaultReadinessProbe } from './default-readiness.probe';

describe('DefaultReadinessProbe', () => {
  it('reports the database as down and not ready (Requirement 1.3.19)', async () => {
    const probe = new DefaultReadinessProbe();
    await expect(probe.check()).resolves.toEqual({ ready: false, database: 'down' });
  });

  it('resolves a fresh result object on each call', async () => {
    const probe = new DefaultReadinessProbe();
    const first = await probe.check();
    const second = await probe.check();
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
  });
});
