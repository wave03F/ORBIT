import { LifecycleService } from './lifecycle.service';
import type { AuditWriter } from '../audit/audit.writer';
import type { EventSequenceWriter } from '../events/event-sequence.writer';
import type { NotificationWriter } from '../notifications/notification.writer';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { Clock } from '../common/ports/clock.port';
import type { RequestContext } from '../common/contracts/request-context';
import type { ShipmentScopeResolver } from './queries/shipment-scope.resolver';

const now = new Date('2026-06-01T09:00:00.000Z');
const USER = 'aaaa1111-2222-4333-8444-aaaaaaaaaaaa';
const OWNER_USER = 'bbbb1111-2222-4333-8444-bbbbbbbbbbbb';
const COURIER_USER = 'cccc1111-2222-4333-8444-cccccccccccc';
const SHIPMENT = 'dddd1111-2222-4333-8444-dddddddddddd';

const clock: Clock = { now: () => now, monotonicMilliseconds: () => 0 };

const ctx: RequestContext = {
  requestId: 'req-lifecycle',
  receivedAt: now,
  method: 'PATCH',
  path: `/api/v1/shipments/${SHIPMENT}/status`,
  sourceIp: '203.0.113.30',
  userAgent: null,
  principal: null,
};

function address(kind: 'PICKUP' | 'DELIVERY') {
  return {
    kind,
    contactName: 'Contact',
    contactPhone: '+15550000001',
    line1: kind === 'PICKUP' ? '100 Orbit Way' : '200 Delivery Ave',
    line2: null,
    city: kind === 'PICKUP' ? 'Austin' : 'Dallas',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
    instructions: null,
  };
}

function shipmentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SHIPMENT,
    trackingNumber: 'ORB-ABCDEF123456',
    customerId: 'customer-1',
    status: 'CREATED',
    serviceLevel: 'EXPRESS',
    description: 'Demo parcel',
    weightGrams: 1500,
    lengthMm: 300,
    widthMm: 200,
    heightMm: 150,
    declaredValueCents: 2500,
    currency: 'USD',
    specialInstructions: null,
    estimatedDeliveryAt: null,
    confirmedAt: null,
    assignedAt: null,
    pickedUpAt: null,
    inTransitAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    cancelledAt: null,
    deliveryFailedAt: null,
    returnedAt: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    addresses: [address('PICKUP'), address('DELIVERY')],
    currentCourier: null,
    customer: { userId: OWNER_USER },
    ...overrides,
  };
}

function harness() {
  const tx = {
    shipment: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    assignment: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() },
    user: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const emitted: unknown[] = [];
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      emitted.push(...plan.realtime);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const events = {
    lock: jest.fn().mockResolvedValue(undefined),
    append: jest
      .fn()
      .mockResolvedValueOnce({ id: 'ev-status', sequence: 2 })
      .mockResolvedValueOnce({ id: 'ev-pod', sequence: 3 }),
  };
  const notifications = { persist: jest.fn().mockResolvedValue([]) };
  const scope = {
    factsFor: jest.fn().mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'customer-1',
      ownCustomerId: 'customer-1',
      ownCourierId: null,
      isOwner: true,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    }),
    assertMutable: jest.fn(),
  };
  const service = new LifecycleService(
    runner,
    clock,
    audit as unknown as AuditWriter,
    events as unknown as EventSequenceWriter,
    notifications as unknown as NotificationWriter,
    scope as unknown as ShipmentScopeResolver,
  );
  return { service, tx, audit, events, notifications, scope, emitted };
}

describe('LifecycleService.transition accepted paths', () => {
  it('confirms: sets status, version, confirmedAt, event, audit, and emission', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.tx.shipment.findUniqueOrThrow.mockResolvedValue(
      shipmentRow({ status: 'CONFIRMED', version: 2, confirmedAt: now }),
    );
    const view = await h.service.transition(
      SHIPMENT,
      { status: 'CONFIRMED', version: 1 },
      ctx,
      USER,
      'CUSTOMER',
    );
    expect(view.status).toBe('CONFIRMED');
    const updateArg = h.tx.shipment.updateMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    };
    expect(updateArg.where).toEqual({ id: SHIPMENT, version: 1 });
    expect(updateArg.data.status).toBe('CONFIRMED');
    expect(updateArg.data.version).toEqual({ increment: 1 });
    expect(updateArg.data.confirmedAt).toBe(now);
    expect(h.events.lock).toHaveBeenCalledTimes(1);
    expect(h.audit.append).toHaveBeenCalledTimes(1);
    expect(h.emitted).toHaveLength(1);
    expect(h.emitted[0]).toMatchObject({ kind: 'shipment-status' });
  });

  it('delivers: appends proof of delivery and closes the active assignment', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(
      shipmentRow({ status: 'OUT_FOR_DELIVERY', version: 4 }),
    );
    h.tx.assignment.findFirst.mockResolvedValue({
      id: 'assignment-1',
      courier: { user: { id: COURIER_USER } },
    });
    h.tx.shipment.findUniqueOrThrow.mockResolvedValue(
      shipmentRow({ status: 'DELIVERED', version: 5, deliveredAt: now }),
    );
    await h.service.transition(
      SHIPMENT,
      { status: 'DELIVERED', version: 4, deliveredTo: 'Front Desk' },
      ctx,
      USER,
      'ADMIN',
    );
    expect(h.events.append).toHaveBeenCalledTimes(2);
    const pod = h.events.append.mock.calls[1]?.[1] as Record<string, unknown>;
    expect(pod.type).toBe('PROOF_OF_DELIVERY');
    expect(pod.description).toContain('Front Desk');
    expect(h.tx.assignment.update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 'assignment-1' },
      data: { endReason: 'DELIVERED', endedByUserId: USER },
    });
    // The terminal status clears the current courier in a separate update.
    expect(h.tx.shipment.update).toHaveBeenCalledWith({
      where: { id: SHIPMENT },
      data: { currentCourier: { disconnect: true } },
    });
  });

  it('fails delivery: notifies active admins and preserves the assignment', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(
      shipmentRow({ status: 'OUT_FOR_DELIVERY', version: 4 }),
    );
    h.tx.assignment.findFirst.mockResolvedValue({
      id: 'assignment-1',
      courier: { user: { id: COURIER_USER } },
    });
    h.tx.user.findMany.mockResolvedValue([{ id: 'admin-1' }]);
    h.tx.shipment.findUniqueOrThrow.mockResolvedValue(
      shipmentRow({ status: 'DELIVERY_FAILED', version: 5, deliveryFailedAt: now }),
    );
    await h.service.transition(
      SHIPMENT,
      { status: 'DELIVERY_FAILED', version: 4, reasonCode: 'RECIPIENT_UNAVAILABLE' },
      ctx,
      USER,
      'ADMIN',
    );
    // The active assignment is preserved for a reattempt.
    expect(h.tx.assignment.update).not.toHaveBeenCalled();
    expect(h.tx.shipment.update).not.toHaveBeenCalled();
    const recipients = (
      h.notifications.persist.mock.calls[0]?.[1] as {
        recipients: Array<{ userId: string; type: string }>;
      }
    ).recipients;
    expect(recipients.some((r) => r.userId === 'admin-1' && r.type === 'DELIVERY_EXCEPTION')).toBe(
      true,
    );
  });

  it('emits one notification event per persisted notification', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.tx.shipment.findUniqueOrThrow.mockResolvedValue(
      shipmentRow({ status: 'CONFIRMED', version: 2 }),
    );
    h.notifications.persist.mockResolvedValue([
      {
        id: 'notif-1',
        userId: OWNER_USER,
        type: 'SHIPMENT_STATUS',
        title: 'Shipment status updated',
        body: 'body',
        shipmentId: SHIPMENT,
        createdAt: now,
        readAt: null,
      },
    ]);
    await h.service.transition(
      SHIPMENT,
      { status: 'CONFIRMED', version: 1 },
      ctx,
      USER,
      'CUSTOMER',
    );
    expect(h.emitted).toHaveLength(2);
    expect(h.emitted[1]).toMatchObject({ kind: 'notification', room: `user:${OWNER_USER}` });
  });
});

describe('LifecycleService.transition rejections', () => {
  it('404s when the shipment disappears inside the transaction', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(null);
    await expect(
      h.service.transition(SHIPMENT, { status: 'CONFIRMED', version: 1 }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('returns VERSION_CONFLICT before evaluating the transition', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow({ version: 7 }));
    await expect(
      h.service.transition(
        SHIPMENT,
        { status: 'DELIVERED', version: 1, deliveredTo: 'X' },
        ctx,
        USER,
        'CUSTOMER',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(h.events.append).not.toHaveBeenCalled();
  });

  it('propagates an INVALID_TRANSITION from the policy', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow({ status: 'DELIVERED' }));
    await expect(
      h.service.transition(SHIPMENT, { status: 'CONFIRMED', version: 1 }, ctx, USER, 'ADMIN'),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
  });

  it('propagates a conditional-field VALIDATION_ERROR with its field', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    await expect(
      h.service.transition(SHIPMENT, { status: 'CANCELLED', version: 1 }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('returns VERSION_CONFLICT when the conditional update affects zero rows', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.tx.shipment.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      h.service.transition(SHIPMENT, { status: 'CONFIRMED', version: 1 }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('delegates mutation scope to the resolver', async () => {
    const h = harness();
    h.scope.assertMutable.mockImplementation(() => {
      throw new Error('out of scope');
    });
    await expect(
      h.service.transition(SHIPMENT, { status: 'CONFIRMED', version: 1 }, ctx, USER, 'CUSTOMER'),
    ).rejects.toThrow('out of scope');
  });
});
