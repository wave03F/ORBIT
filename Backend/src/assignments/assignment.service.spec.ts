import { AssignmentService } from './assignment.service';
import { PaginatedResult } from '../common/contracts/envelope';
import type { AuditWriter } from '../audit/audit.writer';
import type { EventSequenceWriter } from '../events/event-sequence.writer';
import type { NotificationWriter } from '../notifications/notification.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { Clock } from '../common/ports/clock.port';
import type { RequestContext } from '../common/contracts/request-context';

const now = new Date('2026-10-01T10:00:00.000Z');
const ADMIN = 'aaaa5555-6666-4777-8888-aaaaaaaaaaaa';
const SHIPMENT = 'bbbb5555-6666-4777-8888-bbbbbbbbbbbb';
const COURIER = 'cccc5555-6666-4777-8888-cccccccccccc';
const OTHER_COURIER = 'dddd5555-6666-4777-8888-dddddddddddd';
const OWNER_USER = 'eeee5555-6666-4777-8888-eeeeeeeeeeee';
const COURIER_USER = 'ffff5555-6666-4777-8888-ffffffffffff';
const NEW_COURIER_USER = '1111aaaa-6666-4777-8888-111111111111';

const clock: Clock = { now: () => now, monotonicMilliseconds: () => 0 };

const ctx: RequestContext = {
  requestId: 'req-assign',
  receivedAt: now,
  method: 'POST',
  path: `/api/v1/shipments/${SHIPMENT}/assign`,
  sourceIp: '203.0.113.60',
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
    city: 'Austin',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
    instructions: null,
  };
}

function refreshedShipment(overrides: Record<string, unknown> = {}) {
  return {
    id: SHIPMENT,
    trackingNumber: 'ORB-ABCDEF123456',
    status: 'ASSIGNED',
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
    confirmedAt: now,
    assignedAt: now,
    pickedUpAt: null,
    inTransitAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    cancelledAt: null,
    deliveryFailedAt: null,
    returnedAt: null,
    version: 3,
    createdAt: now,
    updatedAt: now,
    addresses: [address('PICKUP'), address('DELIVERY')],
    currentCourier: {
      id: COURIER,
      employeeCode: 'ORB-C-ABC123',
      vehicleType: 'VAN',
      vehiclePlate: 'ORBIT-1',
      user: { firstName: 'Demo', lastName: 'Courier' },
    },
    ...overrides,
  };
}

function courierRow(overrides: Record<string, unknown> = {}) {
  return {
    id: COURIER,
    employeeCode: 'ORB-C-ABC123',
    isAvailable: true,
    userId: COURIER_USER,
    user: { role: 'COURIER', isActive: true },
    ...overrides,
  };
}

function harness(shipmentStatus = 'CONFIRMED', version = 2) {
  const emitted: unknown[] = [];
  const tx = {
    shipment: {
      findUnique: jest.fn().mockResolvedValue({
        id: SHIPMENT,
        status: shipmentStatus,
        version,
        trackingNumber: 'ORB-ABCDEF123456',
        customer: { userId: OWNER_USER },
      }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(refreshedShipment()),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    courier: { findUnique: jest.fn().mockResolvedValue(courierRow()) },
    assignment: {
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'assignment-new' }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      emitted.push(...plan.realtime);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = {
    shipment: {
      findUnique: jest.fn().mockResolvedValue({ id: SHIPMENT }),
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
    assignment: { findMany: jest.fn().mockResolvedValue([]) },
    courier: { findUnique: jest.fn().mockResolvedValue({ id: COURIER }) },
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const events = {
    lock: jest.fn().mockResolvedValue(undefined),
    append: jest.fn().mockResolvedValue({ id: 'event-1', sequence: 3 }),
  };
  const notifications = { persist: jest.fn().mockResolvedValue([]) };
  const service = new AssignmentService(
    runner,
    clock,
    prisma as unknown as PrismaService,
    audit as unknown as AuditWriter,
    events as unknown as EventSequenceWriter,
    notifications as unknown as NotificationWriter,
  );
  return { service, tx, prisma, audit, events, notifications, emitted };
}

const assignDto = { courierId: COURIER, version: 2 };

describe('AssignmentService.assign', () => {
  it('creates the assignment, sets the courier, and emits status before assignment', async () => {
    const h = harness();
    const view = await h.service.assign(SHIPMENT, assignDto, ctx, ADMIN);
    expect(view.status).toBe('ASSIGNED');
    expect(h.tx.assignment.create).toHaveBeenCalledTimes(1);
    expect(h.tx.shipment.update).toHaveBeenCalledWith({
      where: { id: SHIPMENT },
      data: { currentCourier: { connect: { id: COURIER } } },
    });
    const event = h.events.append.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(event.type).toBe('ASSIGNMENT');
    expect(event.visibility).toBe('PUBLIC');
    expect(event.fromStatus).toBe('CONFIRMED');
    expect(event.toStatus).toBe('ASSIGNED');
    expect((h.emitted[0] as { kind: string }).kind).toBe('shipment-status');
    expect((h.emitted[1] as { kind: string }).kind).toBe('shipment-assignment');
  });

  it('returns VERSION_CONFLICT before any eligibility or status check', async () => {
    const h = harness('CONFIRMED', 9);
    await expect(h.service.assign(SHIPMENT, assignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(h.tx.courier.findUnique).not.toHaveBeenCalled();
  });

  it('404s for an absent shipment or courier', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(null);
    await expect(h.service.assign(SHIPMENT, assignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });

    const h2 = harness();
    h2.tx.courier.findUnique.mockResolvedValue(null);
    await expect(h2.service.assign(SHIPMENT, assignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('rejects a status other than CONFIRMED with ASSIGNMENT_CONFLICT', async () => {
    const h = harness('ASSIGNED');
    await expect(h.service.assign(SHIPMENT, assignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'ASSIGNMENT_CONFLICT',
    });
  });

  it('rejects when an active assignment already exists', async () => {
    const h = harness();
    h.tx.assignment.count.mockResolvedValue(1);
    await expect(h.service.assign(SHIPMENT, assignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'ASSIGNMENT_CONFLICT',
    });
  });

  it.each([
    ['unavailable', { isAvailable: false }],
    ['inactive user', { user: { role: 'COURIER', isActive: false } }],
    ['wrong role', { user: { role: 'ADMIN', isActive: true } }],
  ])('rejects an ineligible courier (%s)', async (_label, override) => {
    const h = harness();
    h.tx.courier.findUnique.mockResolvedValue(courierRow(override));
    await expect(h.service.assign(SHIPMENT, assignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'ASSIGNMENT_CONFLICT',
    });
  });

  it('returns VERSION_CONFLICT when the conditional update affects zero rows', async () => {
    const h = harness();
    h.tx.shipment.updateMany.mockResolvedValue({ count: 0 });
    await expect(h.service.assign(SHIPMENT, assignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
  });

  it('omits courier contact values from the event description', async () => {
    const h = harness();
    await h.service.assign(SHIPMENT, assignDto, ctx, ADMIN);
    const event = h.events.append.mock.calls[0]?.[1] as { description: string };
    expect(event.description).not.toContain('@');
    expect(event.description).not.toContain('+1');
  });
});

const reassignDto = { courierId: OTHER_COURIER, version: 2, reason: 'Courier vehicle breakdown' };

describe('AssignmentService.reassign', () => {
  function reassignHarness() {
    const h = harness('ASSIGNED');
    h.tx.courier.findUnique.mockResolvedValue(
      courierRow({ id: OTHER_COURIER, userId: NEW_COURIER_USER }),
    );
    h.tx.assignment.findFirst.mockResolvedValue({
      id: 'assignment-old',
      courierId: COURIER,
      courier: { user: { id: COURIER_USER } },
    });
    return h;
  }

  it('closes the old assignment, creates the new one, and preserves status', async () => {
    const h = reassignHarness();
    await h.service.reassign(SHIPMENT, reassignDto, ctx, ADMIN);
    expect(h.tx.assignment.update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 'assignment-old' },
      data: { endReason: 'REASSIGNED', endedByUserId: ADMIN },
    });
    expect(h.tx.assignment.create).toHaveBeenCalledTimes(1);
    // Status and assignedAt are untouched; only version and updatedAt change.
    const updateData = (
      h.tx.shipment.updateMany.mock.calls[0]?.[0] as {
        data: Record<string, unknown>;
      }
    ).data;
    expect(updateData.status).toBeUndefined();
    expect(updateData.assignedAt).toBeUndefined();
    expect(updateData.version).toEqual({ increment: 1 });
  });

  it('appends one INTERNAL event containing the validated reason', async () => {
    const h = reassignHarness();
    await h.service.reassign(SHIPMENT, reassignDto, ctx, ADMIN);
    const event = h.events.append.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(event.type).toBe('REASSIGNMENT');
    expect(event.visibility).toBe('INTERNAL');
    expect(event.fromStatus).toBe('ASSIGNED');
    expect(event.toStatus).toBe('ASSIGNED');
    expect(event.description).toBe('Courier vehicle breakdown');
  });

  it('notifies the owner plus both couriers', async () => {
    const h = reassignHarness();
    await h.service.reassign(SHIPMENT, reassignDto, ctx, ADMIN);
    const recipients = (
      h.notifications.persist.mock.calls[0]?.[1] as {
        recipients: Array<{ userId: string; type: string }>;
      }
    ).recipients;
    expect(recipients).toEqual([
      { userId: OWNER_USER, type: 'SHIPMENT_STATUS' },
      { userId: COURIER_USER, type: 'COURIER_ASSIGNMENT' },
      { userId: NEW_COURIER_USER, type: 'COURIER_ASSIGNMENT' },
    ]);
  });

  it('rejects a status other than ASSIGNED', async () => {
    const h = harness('IN_TRANSIT');
    h.tx.courier.findUnique.mockResolvedValue(courierRow({ id: OTHER_COURIER }));
    await expect(h.service.reassign(SHIPMENT, reassignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'ASSIGNMENT_CONFLICT',
    });
  });

  it('rejects when no active assignment exists', async () => {
    const h = harness('ASSIGNED');
    h.tx.courier.findUnique.mockResolvedValue(courierRow({ id: OTHER_COURIER }));
    h.tx.assignment.findFirst.mockResolvedValue(null);
    await expect(h.service.reassign(SHIPMENT, reassignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'ASSIGNMENT_CONFLICT',
    });
  });

  it('rejects reassigning to the already assigned courier', async () => {
    const h = reassignHarness();
    await expect(
      h.service.reassign(SHIPMENT, { ...reassignDto, courierId: COURIER }, ctx, ADMIN),
    ).rejects.toMatchObject({ code: 'ASSIGNMENT_CONFLICT' });
  });

  it('returns VERSION_CONFLICT before any state check', async () => {
    const h = harness('ASSIGNED', 7);
    await expect(h.service.reassign(SHIPMENT, reassignDto, ctx, ADMIN)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(h.tx.courier.findUnique).not.toHaveBeenCalled();
  });
});

describe('AssignmentService.history', () => {
  it('404s for an absent shipment', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(null);
    await expect(h.service.history(SHIPMENT)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('orders newest first and excludes credential data', async () => {
    const h = harness();
    const userRow = {
      id: ADMIN,
      email: 'admin@example.com',
      passwordHash: 'secret-hash',
      firstName: 'Ad',
      lastName: 'Min',
      phone: '+15550000009',
      role: 'ADMIN' as const,
      isActive: true,
      tokenVersion: 4,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    h.prisma.assignment.findMany.mockResolvedValue([
      {
        id: 'assignment-1',
        assignedAt: now,
        endedAt: null,
        endReason: null,
        createdAt: now,
        courier: {
          id: COURIER,
          employeeCode: 'ORB-C-ABC123',
          vehicleType: 'VAN',
          vehiclePlate: 'ORBIT-1',
          isAvailable: true,
          createdAt: now,
          updatedAt: now,
          user: userRow,
        },
        assignedBy: userRow,
        endedBy: null,
      },
    ]);
    const rows = await h.service.history(SHIPMENT);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('secret-hash');
    expect(JSON.stringify(rows)).not.toContain('tokenVersion');
    const args = h.prisma.assignment.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy).toEqual([{ assignedAt: 'desc' }, { id: 'desc' }]);
  });
});

describe('AssignmentService.courierAssignments', () => {
  it('scopes to the courier and applies active and status filters', async () => {
    const h = harness();
    const result = await h.service.courierAssignments(COURIER_USER, {
      active: true,
      status: 'IN_TRANSIT',
      assignedFrom: '2026-01-01T00:00:00Z',
      assignedTo: '2026-02-01T00:00:00Z',
    });
    expect(result).toBeInstanceOf(PaginatedResult);
    const args = h.prisma.shipment.findMany.mock.calls[0]?.[0] as {
      where: { assignments: { some: Record<string, unknown> }; status?: string };
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where.assignments.some.courierId).toBe(COURIER);
    expect(args.where.assignments.some.endedAt).toBeNull();
    expect(args.where.status).toBe('IN_TRANSIT');
    expect(args.orderBy[1]).toEqual({ id: 'desc' });
  });

  it('maps active false to an ended assignment predicate', async () => {
    const h = harness();
    await h.service.courierAssignments(COURIER_USER, { active: false });
    const args = h.prisma.shipment.findMany.mock.calls[0]?.[0] as {
      where: { assignments: { some: { endedAt: unknown } } };
    };
    expect(args.where.assignments.some.endedAt).toEqual({ not: null });
  });

  it.each([
    ['assignedAt', { assignedAt: 'desc' }],
    ['updatedAt', { updatedAt: 'desc' }],
    ['status', { status: 'desc' }],
  ])('orders by %s with an id tie-break', async (sortBy, expected) => {
    const h = harness();
    await h.service.courierAssignments(COURIER_USER, { sortBy: sortBy as 'assignedAt' });
    const args = h.prisma.shipment.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy[0]).toEqual(expected);
  });

  it('404s without a courier profile and rejects a reversed range', async () => {
    const h = harness();
    h.prisma.courier.findUnique.mockResolvedValue(null);
    await expect(h.service.courierAssignments(COURIER_USER, {})).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });

    const h2 = harness();
    await expect(
      h2.service.courierAssignments(COURIER_USER, {
        assignedFrom: '2026-05-01T00:00:00Z',
        assignedTo: '2026-01-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
