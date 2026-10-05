import { Injectable } from '@nestjs/common';
import { ReadinessProbe, ReadinessResult } from './readiness-probe.port';

/**
 * Placeholder readiness probe used before the persistence layer exists.
 * Reports the database as down so readiness returns 503 (Requirement 1.3.19)
 * until Phase 2 provides a PostgreSQL-backed probe.
 */
@Injectable()
export class DefaultReadinessProbe implements ReadinessProbe {
  check(): Promise<ReadinessResult> {
    return Promise.resolve({ ready: false, database: 'down' });
  }
}
