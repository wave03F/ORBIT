import { ShutdownRegistry } from './shutdown-registry';
import { InflightTracker } from './inflight-tracker';

describe('ShutdownRegistry', () => {
  it('clears tracked timers on runAll', async () => {
    const registry = new ShutdownRegistry();
    registry.registerInterval(() => undefined, 1000);
    registry.registerTimeout(() => undefined, 1000);
    expect(registry.trackedTimerCount).toBe(2);
    await registry.runAll();
    expect(registry.trackedTimerCount).toBe(0);
  });

  it('runs cleanup hooks in order', async () => {
    const registry = new ShutdownRegistry();
    const order: number[] = [];
    registry.onCleanup(() => {
      order.push(1);
    });
    registry.onCleanup(async () => {
      order.push(2);
    });
    await registry.runAll();
    expect(order).toEqual([1, 2]);
  });

  it('clears a single timer early', () => {
    const registry = new ShutdownRegistry();
    const timer = registry.registerTimeout(() => undefined, 1000);
    registry.clear(timer);
    expect(registry.trackedTimerCount).toBe(0);
  });
});

describe('InflightTracker', () => {
  it('counts enter/exit', () => {
    const tracker = new InflightTracker();
    expect(tracker.inflightCount).toBe(0);
    tracker.enter();
    tracker.enter();
    expect(tracker.inflightCount).toBe(2);
    tracker.exit();
    expect(tracker.inflightCount).toBe(1);
  });

  it('does not go below zero', () => {
    const tracker = new InflightTracker();
    tracker.exit();
    expect(tracker.inflightCount).toBe(0);
  });

  it('tracks draining state', () => {
    const tracker = new InflightTracker();
    expect(tracker.isDraining).toBe(false);
    tracker.beginDraining();
    expect(tracker.isDraining).toBe(true);
  });
});
