import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK } from '../ports/clock.port';
import type { Clock } from '../ports/clock.port';
import { InflightTracker } from './inflight-tracker';
import { ShutdownRegistry } from './shutdown-registry';

export interface ShutdownClosers {
  /** Stop accepting new HTTP connections. */
  closeHttpServer: () => Promise<void>;
  /** Close active Socket.IO connections. */
  closeSockets: () => Promise<void>;
  /** Disconnect the persistence layer. */
  disconnectPersistence: () => Promise<void>;
}

const GRACE_PERIOD_MS = 30_000;
const HARD_DEADLINE_MS = 35_000;
const POLL_INTERVAL_MS = 100;

/**
 * Coordinates ordered graceful shutdown (Requirement 1.2.27–1.2.28):
 * mark draining, stop new connections, wait up to 30s for in-flight HTTP work,
 * close sockets, disconnect persistence, and exit no later than 35s.
 */
@Injectable()
export class GracefulShutdownCoordinator {
  private readonly logger = new Logger(GracefulShutdownCoordinator.name);
  private started = false;

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly inflight: InflightTracker,
    private readonly registry: ShutdownRegistry,
  ) {}

  /**
   * Execute the shutdown sequence. `sleep` and the deadlines are injectable to
   * keep tests fast and deterministic.
   */
  async shutdown(
    closers: ShutdownClosers,
    opts?: {
      gracePeriodMs?: number;
      hardDeadlineMs?: number;
      pollIntervalMs?: number;
      sleep?: (ms: number) => Promise<void>;
    },
  ): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;

    const gracePeriodMs = opts?.gracePeriodMs ?? GRACE_PERIOD_MS;
    const hardDeadlineMs = opts?.hardDeadlineMs ?? HARD_DEADLINE_MS;
    const pollIntervalMs = opts?.pollIntervalMs ?? POLL_INTERVAL_MS;
    const sleep = opts?.sleep ?? defaultSleep;

    const startMs = this.clock.monotonicMilliseconds();
    this.inflight.beginDraining();

    await safe(this.logger, 'closeHttpServer', () => closers.closeHttpServer());

    // Wait for in-flight HTTP work up to the grace period.
    while (this.inflight.inflightCount > 0) {
      const elapsed = this.clock.monotonicMilliseconds() - startMs;
      if (elapsed >= gracePeriodMs) {
        this.logger.warn(
          `Grace period elapsed with ${this.inflight.inflightCount} in-flight request(s); terminating remaining work`,
        );
        break;
      }
      await sleep(pollIntervalMs);
    }

    await safe(this.logger, 'closeSockets', () => closers.closeSockets());
    await this.registry.runAll();
    await safe(this.logger, 'disconnectPersistence', () => closers.disconnectPersistence());

    const totalElapsed = this.clock.monotonicMilliseconds() - startMs;
    if (totalElapsed > hardDeadlineMs) {
      this.logger.error(`Shutdown exceeded hard deadline (${Math.round(totalElapsed)}ms)`);
    }
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

async function safe(logger: Logger, label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    logger.warn(`Shutdown step "${label}" failed: ${(error as Error).message}`);
  }
}
