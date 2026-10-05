/**
 * Transaction and post-commit contracts. A CommitPlan is produced only by
 * work that has successfully committed; a rollback returns no plan, which
 * structurally prevents emitting realtime events before commit.
 *
 * These are intentionally free of NestJS and Prisma types. Phase 2 supplies
 * the concrete `PrismaTransaction` type parameter via module augmentation.
 */

/** Opaque realtime emission; concrete payloads are defined by later phases. */
export interface RealtimeEmission {
  readonly kind: string;
  readonly room: string;
  readonly payload: unknown;
}

/** A socket room membership that must be revoked after a committing change. */
export interface ShipmentRoomRevocation {
  readonly room: string;
  readonly userId: string;
}

export interface CommitPlan<T> {
  readonly value: T;
  readonly realtime: readonly RealtimeEmission[];
  readonly scopeRevocations?: readonly ShipmentRoomRevocation[];
}

export interface Committed<T> extends CommitPlan<T> {
  readonly scopeRevocations: readonly ShipmentRoomRevocation[];
}

export interface TransactionRunner<Tx = unknown> {
  run<T>(
    work: (tx: Tx) => Promise<CommitPlan<T>>,
    options?: { isolation?: 'ReadCommitted' | 'Serializable' },
  ): Promise<Committed<T>>;
}

export interface PostCommitDispatcher {
  dispatch(commit: Committed<unknown>): Promise<void>;
}

export const TRANSACTION_RUNNER = Symbol('TRANSACTION_RUNNER');
export const POST_COMMIT_DISPATCHER = Symbol('POST_COMMIT_DISPATCHER');
