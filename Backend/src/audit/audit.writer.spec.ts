import { AuditWriter, AuditCommand } from './audit.writer';
import { Prisma } from '@prisma/client';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';

/**
 * Deterministic unit specs for AuditWriter. The writer only forwards a
 * sanitized Audit_Record into the caller's transaction, so we assert on the
 * exact `audit.create` payload: field mapping, JsonNull handling for
 * absent before/after state, and redaction of prohibited fields.
 */

interface AuditCreateArg {
  readonly data: Record<string, unknown>;
}

function makeTx(): {
  tx: PrismaTransaction;
  create: jest.Mock<Promise<unknown>, [AuditCreateArg]>;
} {
  const create = jest.fn<Promise<unknown>, [AuditCreateArg]>().mockResolvedValue(undefined);
  const tx = { audit: { create } } as unknown as PrismaTransaction;
  return { tx, create };
}

function firstCreateData(
  create: jest.Mock<Promise<unknown>, [AuditCreateArg]>,
): Record<string, unknown> {
  const call = create.mock.calls[0];
  if (!call) {
    throw new Error('expected audit.create to have been called');
  }
  return call[0].data;
}

function baseCommand(overrides: Partial<AuditCommand> = {}): AuditCommand {
  return {
    actorUserId: 'actor-1',
    action: 'auth.login',
    entityType: 'User',
    entityId: 'user-1',
    requestId: 'req-1',
    ipAddress: '203.0.113.1',
    userAgent: 'jest-agent',
    ...overrides,
  };
}

describe('AuditWriter', () => {
  it('maps every scalar command field onto the create payload', async () => {
    const writer = new AuditWriter();
    const { tx, create } = makeTx();

    await writer.append(tx, baseCommand());

    expect(create).toHaveBeenCalledTimes(1);
    const data = firstCreateData(create);
    expect(data).toMatchObject({
      actorUserId: 'actor-1',
      action: 'auth.login',
      entityType: 'User',
      entityId: 'user-1',
      requestId: 'req-1',
      ipAddress: '203.0.113.1',
      userAgent: 'jest-agent',
    });
  });

  it('writes Prisma.JsonNull when before/after state is omitted', async () => {
    const writer = new AuditWriter();
    const { tx, create } = makeTx();

    await writer.append(tx, baseCommand());

    const data = firstCreateData(create);
    expect(data.beforeState).toBe(Prisma.JsonNull);
    expect(data.afterState).toBe(Prisma.JsonNull);
  });

  it('writes Prisma.JsonNull when before/after state is explicitly null', async () => {
    const writer = new AuditWriter();
    const { tx, create } = makeTx();

    await writer.append(tx, baseCommand({ beforeState: null, afterState: null }));

    const data = firstCreateData(create);
    expect(data.beforeState).toBe(Prisma.JsonNull);
    expect(data.afterState).toBe(Prisma.JsonNull);
  });

  it('preserves non-prohibited fields in a provided afterState', async () => {
    const writer = new AuditWriter();
    const { tx, create } = makeTx();

    await writer.append(
      tx,
      baseCommand({ afterState: { role: 'CUSTOMER', isActive: true, sessionsRevoked: 2 } }),
    );

    const data = firstCreateData(create);
    expect(data.afterState).toEqual({ role: 'CUSTOMER', isActive: true, sessionsRevoked: 2 });
  });

  it('redacts prohibited secret and PII fields in before/after state', async () => {
    const writer = new AuditWriter();
    const { tx, create } = makeTx();

    await writer.append(
      tx,
      baseCommand({
        beforeState: { email: 'user@example.com', keep: 'ok' },
        afterState: { password: 'hunter2', refreshToken: 'tok', nested: { phone: '+15551234567' } },
      }),
    );

    const data = firstCreateData(create);
    expect(data.beforeState).toEqual({ email: '[REDACTED]', keep: 'ok' });
    expect(data.afterState).toEqual({
      password: '[REDACTED]',
      refreshToken: '[REDACTED]',
      nested: { phone: '[REDACTED]' },
    });
  });

  it('accepts a null actorUserId (system-generated records)', async () => {
    const writer = new AuditWriter();
    const { tx, create } = makeTx();

    await writer.append(tx, baseCommand({ actorUserId: null, userAgent: null }));

    const data = firstCreateData(create);
    expect(data.actorUserId).toBeNull();
    expect(data.userAgent).toBeNull();
  });

  it('propagates a rejection from the underlying create', async () => {
    const writer = new AuditWriter();
    const create = jest
      .fn<Promise<unknown>, [AuditCreateArg]>()
      .mockRejectedValue(new Error('db down'));
    const tx = { audit: { create } } as unknown as PrismaTransaction;

    await expect(writer.append(tx, baseCommand())).rejects.toThrow('db down');
  });
});
