import {
  AppendEventInput,
  EVENT_SEQUENCE_NAMESPACE,
  EventSequenceWriter,
} from './event-sequence.writer';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';

const SHIPMENT = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';
const OCCURRED = new Date('2026-07-01T00:00:00.000Z');

function input(overrides: Partial<AppendEventInput> = {}): AppendEventInput {
  return {
    shipmentId: SHIPMENT,
    type: 'STATUS_CHANGED',
    description: 'Status changed',
    visibility: 'PUBLIC',
    actorUserId: ACTOR,
    occurredAt: OCCURRED,
    ...overrides,
  };
}

/** A transaction stub that records the raw lock statement and created rows. */
function txStub(existingHighest: number | null) {
  const created: Array<Record<string, unknown>> = [];
  const rawCalls: unknown[][] = [];
  let nextId = 1;
  const tx = {
    $executeRaw: jest.fn((...args: unknown[]) => {
      rawCalls.push(args);
      return Promise.resolve(1);
    }),
    deliveryEvent: {
      findFirst: jest.fn(() =>
        Promise.resolve(existingHighest === null ? null : { sequence: existingHighest }),
      ),
      create: jest.fn((args: { data: Record<string, unknown> }) => {
        created.push(args.data);
        const sequence = args.data.sequence as number;
        return Promise.resolve({ id: `event-${nextId++}`, sequence });
      }),
    },
  };
  return { tx: tx as unknown as PrismaTransaction, created, rawCalls, raw: tx.$executeRaw };
}

describe('EventSequenceWriter.lock', () => {
  it('acquires a transaction-scoped advisory lock in the event namespace', async () => {
    const writer = new EventSequenceWriter();
    const stub = txStub(null);
    await writer.lock(stub.tx, SHIPMENT);
    expect(stub.raw).toHaveBeenCalledTimes(1);
    // The namespace constant is stable so every producer shares one lock key.
    expect(EVENT_SEQUENCE_NAMESPACE).toBe(7001);
  });

  it('uses the same lock for the same shipment and a different one otherwise', async () => {
    const writer = new EventSequenceWriter();
    const stub = txStub(null);
    await writer.lock(stub.tx, SHIPMENT);
    await writer.lock(stub.tx, SHIPMENT);
    await writer.lock(stub.tx, '33333333-3333-4333-8333-333333333333');
    expect(stub.raw).toHaveBeenCalledTimes(3);
    const serialized = stub.rawCalls.map((call) => JSON.stringify(call));
    expect(serialized[0]).toBe(serialized[1]);
    expect(serialized[0]).not.toBe(serialized[2]);
  });
});

describe('EventSequenceWriter.append', () => {
  it('starts the sequence at one for the first event', async () => {
    const writer = new EventSequenceWriter();
    const stub = txStub(null);
    const appended = await writer.append(stub.tx, input());
    expect(appended.sequence).toBe(1);
    expect(appended.id).toBe('event-1');
  });

  it('continues from the highest existing sequence', async () => {
    const writer = new EventSequenceWriter();
    const stub = txStub(7);
    await expect(writer.append(stub.tx, input())).resolves.toMatchObject({ sequence: 8 });
  });

  it('reads the highest sequence with a descending ordered lookup', async () => {
    const writer = new EventSequenceWriter();
    const stub = txStub(3);
    await writer.append(stub.tx, input());
    const args = (stub.tx.deliveryEvent.findFirst as jest.Mock).mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Record<string, unknown>;
      select: Record<string, unknown>;
    };
    expect(args.where).toEqual({ shipmentId: SHIPMENT });
    expect(args.orderBy).toEqual({ sequence: 'desc' });
    expect(args.select).toEqual({ sequence: true });
  });

  it('persists every declared field and normalizes optional values to null', async () => {
    const writer = new EventSequenceWriter();
    const stub = txStub(null);
    await writer.append(stub.tx, input());
    expect(stub.created[0]).toEqual({
      shipmentId: SHIPMENT,
      sequence: 1,
      type: 'STATUS_CHANGED',
      fromStatus: null,
      toStatus: null,
      description: 'Status changed',
      reasonCode: null,
      locationText: null,
      visibility: 'PUBLIC',
      actorUserId: ACTOR,
      occurredAt: OCCURRED,
    });
  });

  it('persists supplied optional values verbatim', async () => {
    const writer = new EventSequenceWriter();
    const stub = txStub(null);
    await writer.append(
      stub.tx,
      input({
        fromStatus: 'CREATED',
        toStatus: 'CONFIRMED',
        reasonCode: 'CUSTOMER_REQUEST',
        locationText: 'Austin',
        visibility: 'INTERNAL',
        actorUserId: null,
      }),
    );
    expect(stub.created[0]).toMatchObject({
      fromStatus: 'CREATED',
      toStatus: 'CONFIRMED',
      reasonCode: 'CUSTOMER_REQUEST',
      locationText: 'Austin',
      visibility: 'INTERNAL',
      actorUserId: null,
    });
  });

  it.each([
    'STATUS_CHANGED',
    'ASSIGNMENT',
    'REASSIGNMENT',
    'NOTE',
    'EXCEPTION',
    'PROOF_OF_DELIVERY',
  ] as const)('accepts the %s event type', async (type) => {
    const writer = new EventSequenceWriter();
    const stub = txStub(null);
    await writer.append(stub.tx, input({ type }));
    expect(stub.created[0]?.type).toBe(type);
  });

  it('allocates contiguous sequences across successive appends', async () => {
    const writer = new EventSequenceWriter();
    // A stub whose findFirst reflects the rows created so far, as the
    // advisory-locked read does inside one transaction.
    const rows: Array<{ sequence: number }> = [];
    const tx = {
      deliveryEvent: {
        findFirst: jest.fn(() =>
          Promise.resolve(
            rows.length === 0 ? null : { sequence: Math.max(...rows.map((row) => row.sequence)) },
          ),
        ),
        create: jest.fn((args: { data: { sequence: number } }) => {
          rows.push({ sequence: args.data.sequence });
          return Promise.resolve({
            id: `event-${args.data.sequence}`,
            sequence: args.data.sequence,
          });
        }),
      },
    } as unknown as PrismaTransaction;

    const sequences: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      sequences.push((await writer.append(tx, input())).sequence);
    }
    expect(sequences).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
