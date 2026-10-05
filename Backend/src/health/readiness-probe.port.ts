/**
 * Readiness probe port. Phase 2 (persistence) supplies the real implementation
 * that races `SELECT 1` plus migration-manifest comparison against a 2000 ms
 * deadline. Until then a default probe reports the database as unavailable.
 */
export type DatabaseStatus = 'up' | 'down' | 'migration_pending';

export interface ReadinessResult {
  ready: boolean;
  database: DatabaseStatus;
}

export interface ReadinessProbe {
  check(): Promise<ReadinessResult>;
}

export const READINESS_PROBE = Symbol('READINESS_PROBE');
