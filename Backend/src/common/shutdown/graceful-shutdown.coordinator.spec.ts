import { GracefulShutdownCoordinator } from './graceful-shutdown.coordinator';
import { InflightTracker } from './inflight-tracker';
import { ShutdownRegistry } from './shutdown-registry';
import type { Clock } from '../ports/clock.port';

function makeClock(sequence: number[]): Clock {
  let i = 0;
  return {
    now: () => new Date(0),
    monotonicMilliseconds: () => {
      const value = sequence[Math.min(i, sequence.length - 1)] as number;
      i += 1;
      return value;
    },
  };
}

describe('GracefulShutdownCoordinator', () => {
  it('runs closers in order and completes when no work is in-flight', async () => {
    const order: string[] = [];
    const clock = makeClock([0, 0, 0]);
    const inflight = new InflightTracker();
    const registry = new ShutdownRegistry();
    const coordinator = new GracefulShutdownCoordinator(clock, inflight, registry);

    await coordinator.shutdown(
      {
        closeHttpServer: async () => {
          order.push('http');
        },
        closeSockets: async () => {
          order.push('sockets');
        },
        disconnectPersistence: async () => {
          order.push('persistence');
        },
      },
      { sleep: async () => undefined },
    );

    expect(order).toEqual(['http', 'sockets', 'persistence']);
    expect(inflight.isDraining).toBe(true);
  });

  it('waits for in-flight work to drain within the grace period', async () => {
    const clock = makeClock([0, 100, 200, 300]);
    const inflight = new InflightTracker();
    inflight.enter();
    inflight.enter();
    const registry = new ShutdownRegistry();
    const coordinator = new GracefulShutdownCoordinator(clock, inflight, registry);

    let polls = 0;
    await coordinator.shutdown(
      {
        closeHttpServer: async () => undefined,
        closeSockets: async () => undefined,
        disconnectPersistence: async () => undefined,
      },
      {
        gracePeriodMs: 30000,
        pollIntervalMs: 10,
        sleep: async () => {
          polls += 1;
          if (polls === 1) {
            inflight.exit();
          } else {
            inflight.exit();
          }
        },
      },
    );
    expect(inflight.inflightCount).toBe(0);
  });

  it('stops waiting once the grace period elapses', async () => {
    // monotonic returns start=0 then values exceeding the grace period.
    const clock = makeClock([0, 40000, 40000, 40000]);
    const inflight = new InflightTracker();
    inflight.enter();
    const registry = new ShutdownRegistry();
    const coordinator = new GracefulShutdownCoordinator(clock, inflight, registry);

    await coordinator.shutdown(
      {
        closeHttpServer: async () => undefined,
        closeSockets: async () => undefined,
        disconnectPersistence: async () => undefined,
      },
      { gracePeriodMs: 30000, sleep: async () => undefined },
    );
    // Still exits even though work remained.
    expect(inflight.inflightCount).toBe(1);
  });

  it('runs registry cleanup during shutdown and is idempotent', async () => {
    const clock = makeClock([0, 0, 0]);
    const inflight = new InflightTracker();
    const registry = new ShutdownRegistry();
    let cleaned = 0;
    registry.onCleanup(() => {
      cleaned += 1;
    });
    const coordinator = new GracefulShutdownCoordinator(clock, inflight, registry);

    const closers = {
      closeHttpServer: async () => undefined,
      closeSockets: async () => undefined,
      disconnectPersistence: async () => undefined,
    };
    await coordinator.shutdown(closers, { sleep: async () => undefined });
    await coordinator.shutdown(closers, { sleep: async () => undefined });
    expect(cleaned).toBe(1);
  });
});
