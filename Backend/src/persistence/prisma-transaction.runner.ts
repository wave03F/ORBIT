import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CommitPlan, Committed, TransactionRunner } from '../common/contracts/transaction';
import { PrismaService } from './prisma.service';
import { translatePersistenceError } from './persistence-error.translator';
import { PostCommitDispatcherHolder } from '../common/realtime/post-commit-dispatcher.holder';

/** The transaction client type exposed to use-case work units. */
export type PrismaTransaction = Prisma.TransactionClient;

/**
 * Prisma-backed TransactionRunner (Task 2.8). `run` resolves only after a
 * successful commit, so a CommitPlan can never be produced for rolled-back
 * work — structurally preventing pre-commit realtime emission. Constraint
 * errors are translated to stable ApplicationError codes.
 */
@Injectable()
export class PrismaTransactionRunner implements TransactionRunner<PrismaTransaction> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dispatcher: PostCommitDispatcherHolder,
  ) {}

  async run<T>(
    work: (tx: PrismaTransaction) => Promise<CommitPlan<T>>,
    options?: { isolation?: 'ReadCommitted' | 'Serializable' },
  ): Promise<Committed<T>> {
    const isolationLevel =
      options?.isolation === 'Serializable'
        ? Prisma.TransactionIsolationLevel.Serializable
        : Prisma.TransactionIsolationLevel.ReadCommitted;

    let committed: Committed<T>;
    try {
      const plan = await this.prisma.$transaction(async (tx) => work(tx), { isolationLevel });
      committed = {
        value: plan.value,
        realtime: plan.realtime,
        scopeRevocations: plan.scopeRevocations ?? [],
      };
    } catch (error) {
      const translated = translatePersistenceError(error);
      if (translated) {
        throw translated;
      }
      throw error;
    }

    // Dispatch only after a successful commit (Requirements 6.3.9, 8.2.8–8.2.9).
    if (committed.realtime.length > 0 || committed.scopeRevocations.length > 0) {
      await this.dispatcher.dispatch(committed);
    }
    return committed;
  }
}

/**
 * Acquire a transaction-scoped advisory lock on a stable 64-bit key derived
 * from a UUID. Used by event-sequence, seed, and admin invariants to serialize
 * concurrent writers (design 12.5).
 */
export async function advisoryXactLock(
  tx: PrismaTransaction,
  namespace: number,
  uuid: string,
): Promise<void> {
  const key = advisoryKeyFromUuid(uuid);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${namespace}::int, ${key}::int)`;
}

/**
 * Derive a stable signed 32-bit integer from a UUID for use as the second
 * advisory-lock key component. Deterministic and collision-tolerant because it
 * is combined with a namespace.
 */
export function advisoryKeyFromUuid(uuid: string): number {
  let hash = 0;
  for (let i = 0; i < uuid.length; i += 1) {
    hash = (hash * 31 + uuid.charCodeAt(i)) | 0;
  }
  return hash;
}
