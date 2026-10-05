import { RefreshRetentionService } from './refresh-retention.service';
import { AuditWriter } from '../audit/audit.writer';
import type { Clock } from '../common/ports/clock.port';
import type { CommitPlan, Committed, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';

/**
 * Deterministic unit specs for RefreshRetentionService. The transaction runner
 * is a fake that simply invokes the work unit with a mocked tx and wraps its
 * CommitPlan as a Committed result. The clock is fixed so the 30-day cutoff is
 * exact and assertable.
 */

const NOW = new Date('2026-03-31T00:00:00.000Z');
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const EXPECTED_CUTOFF = new Date(NOW.getTime() - RETENTION_MS);

class FixedClock implements Clock {
  now(): Date {
    return NOW;
  }
  monotonicMilliseconds(): number {
    return 0;
  }
}

interface TxMocks {
  tx: PrismaTransaction;
  findMany: jest.Mock;
  deleteMany: jest.Mock;
}

function makeTx(): TxMocks {
  const findMany = jest.fn();
  const deleteMany = jest.fn();
  const tx = { refreshToken: { findMany, deleteMany } } as unknown as PrismaTransaction;
  return { tx, findMany, deleteMany };
}

function makeRunner(tx: PrismaTransaction): TransactionRunner<PrismaTransaction> {
  return {
    async run<T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>): Promise<Committed<T>> {
      const plan = await work(tx);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
}

function makeAudit(): { audit: AuditWriter; append: jest.Mock } {
  const append = jest.fn().mockResolvedValue(undefined);
  const audit = { append } as unknown as AuditWriter;
  return { audit, append };
}

describe('RefreshRetentionService.runRetention', () => {
  it('computes the exact 30-day cutoff and queries only leaf eligible rows', async () => {
    const { tx, findMany, deleteMany } = makeTx();
    findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    deleteMany.mockResolvedValue({ count: 2 });
    const { audit } = makeAudit();
    const svc = new RefreshRetentionService(new FixedClock(), makeRunner(tx), audit);

    await svc.runRetention();

    const where = findMany.mock.calls[0][0].where;
    expect(where.replaces).toEqual({ none: {} });
    expect(where.OR).toEqual([
      { revokedAt: { lte: EXPECTED_CUTOFF } },
      { revokedAt: null, expiresAt: { lte: EXPECTED_CUTOFF } },
    ]);
  });

  it('deletes eligible rows by id and reports the deleted count', async () => {
    const { tx, findMany, deleteMany } = makeTx();
    findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    deleteMany.mockResolvedValue({ count: 3 });
    const { audit } = makeAudit();
    const svc = new RefreshRetentionService(new FixedClock(), makeRunner(tx), audit);

    const result = await svc.runRetention();

    expect(result).toEqual({ deletedCount: 3 });
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['a', 'b', 'c'] } } });
  });

  it('skips deleteMany entirely when nothing is eligible', async () => {
    const { tx, findMany, deleteMany } = makeTx();
    findMany.mockResolvedValue([]);
    const { audit } = makeAudit();
    const svc = new RefreshRetentionService(new FixedClock(), makeRunner(tx), audit);

    const result = await svc.runRetention();

    expect(result).toEqual({ deletedCount: 0 });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('appends one sanitized maintenance audit record with the deleted count', async () => {
    const { tx, findMany, deleteMany } = makeTx();
    findMany.mockResolvedValue([{ id: 'a' }]);
    deleteMany.mockResolvedValue({ count: 1 });
    const { audit, append } = makeAudit();
    const svc = new RefreshRetentionService(new FixedClock(), makeRunner(tx), audit);

    await svc.runRetention();

    expect(append).toHaveBeenCalledTimes(1);
    expect(append).toHaveBeenCalledWith(tx, {
      actorUserId: null,
      action: 'auth.refresh_retention',
      entityType: 'RefreshToken',
      entityId: 'retention',
      requestId: 'system-retention',
      ipAddress: 'system',
      userAgent: null,
      afterState: { deletedCount: 1 },
    });
  });
});
