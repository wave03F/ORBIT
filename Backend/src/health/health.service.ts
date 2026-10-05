import { Inject, Injectable } from '@nestjs/common';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { READINESS_PROBE } from './readiness-probe.port';
import type { ReadinessProbe } from './readiness-probe.port';
import { APP_VERSION } from './app-version';

export interface LivenessView {
  status: 'alive';
  timestamp: string;
  uptimeSeconds: number;
  version: string;
}

export interface ReadinessView {
  status: 'ready';
  database: 'up';
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(READINESS_PROBE) private readonly readinessProbe: ReadinessProbe,
  ) {}

  /**
   * Liveness never queries PostgreSQL or Ollama (Requirements 1.3.16–1.3.17,
   * 1.3.20). uptimeSeconds is a non-negative integer.
   */
  liveness(): LivenessView {
    return {
      status: 'alive',
      timestamp: this.clock.now().toISOString(),
      uptimeSeconds: Math.max(0, Math.floor(process.uptime())),
      version: APP_VERSION,
    };
  }

  /**
   * Readiness delegates to the probe. Returns a ready view only when the
   * database is up and migrations match; otherwise the controller maps the
   * failure to a 503 DATABASE_UNAVAILABLE (Requirements 1.3.18–1.3.19).
   */
  async readiness(): Promise<
    { ok: true; view: ReadinessView } | { ok: false; database: 'down' | 'migration_pending' }
  > {
    const result = await this.readinessProbe.check();
    if (result.ready && result.database === 'up') {
      return { ok: true, view: { status: 'ready', database: 'up' } };
    }
    const database = result.database === 'migration_pending' ? 'migration_pending' : 'down';
    return { ok: false, database };
  }
}
