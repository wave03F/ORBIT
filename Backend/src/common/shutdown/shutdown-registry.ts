import { Injectable } from '@nestjs/common';

export type CleanupHook = () => void | Promise<void>;

/**
 * Central registry for timers and cleanup hooks so graceful shutdown can clear
 * them deterministically and leave no open handles in tests (Task 1.9).
 */
@Injectable()
export class ShutdownRegistry {
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly cleanupHooks: CleanupHook[] = [];

  /** Register an interval and track it for shutdown clearing. */
  registerInterval(callback: () => void, intervalMs: number): NodeJS.Timeout {
    const timer = setInterval(callback, intervalMs);
    // Do not keep the event loop alive solely for this timer.
    timer.unref?.();
    this.timers.add(timer);
    return timer;
  }

  /** Register a timeout and track it for shutdown clearing. */
  registerTimeout(callback: () => void, timeoutMs: number): NodeJS.Timeout {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      callback();
    }, timeoutMs);
    timer.unref?.();
    this.timers.add(timer);
    return timer;
  }

  /** Clear a tracked timer early. */
  clear(timer: NodeJS.Timeout): void {
    clearInterval(timer);
    clearTimeout(timer);
    this.timers.delete(timer);
  }

  /** Register an async cleanup hook invoked during shutdown. */
  onCleanup(hook: CleanupHook): void {
    this.cleanupHooks.push(hook);
  }

  /** Clear all timers and run all cleanup hooks. */
  async runAll(): Promise<void> {
    for (const timer of this.timers) {
      clearInterval(timer);
      clearTimeout(timer);
    }
    this.timers.clear();
    for (const hook of this.cleanupHooks) {
      await hook();
    }
  }

  get trackedTimerCount(): number {
    return this.timers.size;
  }
}
