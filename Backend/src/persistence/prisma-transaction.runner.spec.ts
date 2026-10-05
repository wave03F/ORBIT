jest.mock('@prisma/client', () => ({
  // PrismaService extends PrismaClient; a minimal base keeps the import graph loadable.
  PrismaClient: class {
    $connect = jest.fn();
    $disconnect = jest.fn();
  },
  Prisma: {
    TransactionIsolationLevel: {
      ReadCommitted: 'ReadCommitted',
      Serializable: 'Serializable',
    },
  },
}));

import {
  advisoryKeyFromUuid,
  advisoryXactLock,
  PrismaTransactionRunner,
  type PrismaTransaction,
} from './prisma-transaction.runner';
import type { PrismaService } from './prisma.service';
import type { CommitPlan } from '../common/contracts/transaction';
import type { PostCommitDispatcherHolder } from '../common/realtime/post-commit-dispatcher.holder';
import { ApplicationError } from '../common/errors/application-error';

/** A dispatcher holder double; realtime dispatch is covered by its own suite. */
function holderStub(): PostCommitDispatcherHolder {
  return {
    register: jest.fn(),
    dispatch: jest.fn().mockResolvedValue(undefined),
  } as unknown as PostCommitDispatcherHolder;
}

interface TransactionCall {
  options: { isolationLevel: string } | undefined;
}

function fakePrisma(
  behavior: (work: (tx: PrismaTransaction) => Promise<unknown>) => Promise<unknown>,
): { prisma: PrismaService; calls: TransactionCall[] } {
  const calls: TransactionCall[] = [];
  const prisma = {
    $transaction: (
      work: (tx: PrismaTransaction) => Promise<unknown>,
      options: { isolationLevel: string },
    ) => {
      calls.push({ options });
      return behavior(work);
    },
  } as unknown as PrismaService;
  return { prisma, calls };
}

function passthroughPrisma(): { prisma: PrismaService; calls: TransactionCall[] } {
  const tx = {} as PrismaTransaction;
  return fakePrisma((work) => work(tx));
}

describe('PrismaTransactionRunner', () => {
  it('commits and returns the plan value, realtime, and default scopeRevocations', async () => {
    const { prisma, calls } = passthroughPrisma();
    const runner = new PrismaTransactionRunner(prisma, holderStub());
    const plan: CommitPlan<number> = {
      value: 7,
      realtime: [{ kind: 'k', room: 'r', payload: {} }],
    };
    const result = await runner.run(async () => plan);
    expect(result.value).toBe(7);
    expect(result.realtime).toEqual(plan.realtime);
    expect(result.scopeRevocations).toEqual([]);
    expect(calls[0]?.options?.isolationLevel).toBe('ReadCommitted');
  });

  it('preserves explicit scopeRevocations from the plan', async () => {
    const { prisma } = passthroughPrisma();
    const runner = new PrismaTransactionRunner(prisma, holderStub());
    const revocations = [{ room: 'shipment:1', userId: 'u-1' }];
    const result = await runner.run(async () => ({
      value: 'ok',
      realtime: [],
      scopeRevocations: revocations,
    }));
    expect(result.scopeRevocations).toEqual(revocations);
  });

  it('uses ReadCommitted by default when no isolation option is supplied', async () => {
    const { prisma, calls } = passthroughPrisma();
    const runner = new PrismaTransactionRunner(prisma, holderStub());
    await runner.run(async () => ({ value: 1, realtime: [] }));
    expect(calls[0]?.options?.isolationLevel).toBe('ReadCommitted');
  });

  it('selects Serializable isolation when requested', async () => {
    const { prisma, calls } = passthroughPrisma();
    const runner = new PrismaTransactionRunner(prisma, holderStub());
    await runner.run(async () => ({ value: 1, realtime: [] }), { isolation: 'Serializable' });
    expect(calls[0]?.options?.isolationLevel).toBe('Serializable');
  });

  it('selects ReadCommitted when explicitly requested', async () => {
    const { prisma, calls } = passthroughPrisma();
    const runner = new PrismaTransactionRunner(prisma, holderStub());
    await runner.run(async () => ({ value: 1, realtime: [] }), { isolation: 'ReadCommitted' });
    expect(calls[0]?.options?.isolationLevel).toBe('ReadCommitted');
  });

  it('translates a Prisma constraint error into a stable ApplicationError', async () => {
    const { prisma } = fakePrisma(() =>
      Promise.reject({ code: 'P2002', meta: { target: ['email'] } }),
    );
    const runner = new PrismaTransactionRunner(prisma, holderStub());
    try {
      await runner.run(async () => ({ value: 1, realtime: [] }));
      throw new Error('expected translation');
    } catch (error) {
      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).code).toBe('DUPLICATE_RESOURCE');
    }
  });

  it('rethrows an untranslatable error unchanged', async () => {
    const original = new Error('unexpected');
    const { prisma } = fakePrisma(() => Promise.reject(original));
    const runner = new PrismaTransactionRunner(prisma, holderStub());
    await expect(runner.run(async () => ({ value: 1, realtime: [] }))).rejects.toBe(original);
  });
});

describe('advisoryKeyFromUuid', () => {
  it('is deterministic for the same UUID', () => {
    const uuid = '11111111-2222-3333-4444-555555555555';
    expect(advisoryKeyFromUuid(uuid)).toBe(advisoryKeyFromUuid(uuid));
  });

  it('produces a signed 32-bit integer', () => {
    const key = advisoryKeyFromUuid('abcdef00-1234-5678-9abc-def012345678');
    expect(Number.isInteger(key)).toBe(true);
    expect(key).toBeGreaterThanOrEqual(-(2 ** 31));
    expect(key).toBeLessThanOrEqual(2 ** 31 - 1);
  });

  it('returns 0 for an empty string', () => {
    expect(advisoryKeyFromUuid('')).toBe(0);
  });

  it('differs for different inputs', () => {
    expect(advisoryKeyFromUuid('a')).not.toBe(advisoryKeyFromUuid('b'));
  });
});

describe('advisoryXactLock', () => {
  it('issues a pg_advisory_xact_lock with the namespace and derived key', async () => {
    const executeRaw = jest.fn().mockResolvedValue(1);
    const tx = { $executeRaw: executeRaw } as unknown as PrismaTransaction;
    const uuid = '11111111-2222-3333-4444-555555555555';
    await advisoryXactLock(tx, 42, uuid);
    expect(executeRaw).toHaveBeenCalledTimes(1);
    // Tagged-template invocation: first arg is the template strings array, then interpolated values.
    const callArgs = executeRaw.mock.calls[0] as unknown[];
    expect(callArgs[1]).toBe(42);
    expect(callArgs[2]).toBe(advisoryKeyFromUuid(uuid));
  });
});
