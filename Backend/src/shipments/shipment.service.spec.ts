import { ShipmentService } from './shipment.service';
import { PaginatedResult } from '../common/contracts/envelope';
import type { AuditWriter } from '../audit/audit.writer';
import type { EventSequenceWriter } from '../events/event-sequence.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { Clock } from '../common/ports/clock.port';
import type { RequestContext, Role } from '../common/contracts/request-context';
import type { ShipmentScopeResolver } from './queries/shipment-scope.resolver';
import type { TrackingNumberGenerator } from './policies/shipment-identity.policy';
import { ApplicationError } from '../common/errors/application-error';

const now = new Date('2026-05-01T08:00:00.000Z');
const USER = 'dddddddd-1111-4111-8111-dddddddddddd';
const SHIPMENT = 'eeeeeeee-2222-4222-8222-eeeeeeeeeeee';
const CUSTOMER = 'ffffffff-3333-4333-8333-ffffffffffff';

const clock: Clock = { now: () => now, monotonicMilliseconds: () => 0 };

const ctx: RequestContext = {
  requestId: 'req-ship',
  receivedAt: now,
  method: 'POST',
  path: '/api/v1/shipments',
  sourceIp: '203.0.113.20',
  userAgent: null,
  principal: null,
};

function address(kind: 'PICKUP' | 'DELIVERY') {
  return {
    kind,
    contactName: `${kind} Contact`,
    contactPhone: '+15550000001',
    line1: kind === 'PICKUP' ? '100 Orbit Way' : '200 Delivery Ave',
    line2: null,
    city: kind === 'PICKUP' ? 'Austin' : 'Dallas',
    stateOrProvince: 'Texas',
    postalCode: kind === 'PICKUP' ? '78701' : '75201',
    countryCode: 'US',
    instructions: null,
  };
}

function shipmentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SHIPMENT,
    trackingNumber: 'ORB-ABCDEF123456',
    customerId: CUSTOMER,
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
    ...overrides,
  };
}

const createDto = {
  serviceLevel: 'EXPRESS' as const,
  package: {
    description: 'Demo parcel',
    weightGrams: 1500,
    lengthMm: 300,
    widthMm: 200,
    heightMm: 150,
    declaredValueCents: 2500,
    currency: 'USD',
  },
  pickupAddress: {
    contactName: 'Pickup',
    contactPhone: '+15550000001',
    line1: '100 Orbit Way',
    city: 'Austin',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
  },
  deliveryAddress: {
    contactName: 'Delivery',
    contactPhone: '+15550000002',
    line1: '200 Delivery Ave',
    city: 'Dallas',
    stateOrProvince: 'Texas',
    postalCode: '75201',
    countryCode: 'US',
  },
};

function trackingConflict(): Error & { code: string; meta: { target: string[] } } {
  const error = new Error('unique') as Error & { code: string; meta: { target: string[] } };
  error.code = 'P2002';
  error.meta = { target: ['tracking_number'] };
  return error;
}

function harness() {
  const tx = {
    shipment: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    address: { update: jest.fn() },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = {
    customer: { findUnique: jest.fn().mockResolvedValue({ id: CUSTOMER }) },
    shipment: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      findUniqueOrThrow: jest.fn().mockResolvedValue(shipmentRow()),
    },
    deliveryEvent: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const events = {
    lock: jest.fn().mockResolvedValue(undefined),
    append: jest.fn().mockResolvedValue({ id: 'ev-1', sequence: 1 }),
  };
  const scope = {
    profileIds: jest.fn().mockResolvedValue({ customerId: CUSTOMER, courierId: null }),
    factsFor: jest.fn().mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: CUSTOMER,
      ownCustomerId: CUSTOMER,
      ownCourierId: null,
      isOwner: true,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    }),
    assertReadable: jest.fn().mockReturnValue('FULL'),
    canSeeInternalEvents: jest.fn().mockReturnValue(false),
  };
  const tracking = { candidate: jest.fn().mockReturnValue('ORB-ABCDEF123456') };
  const service = new ShipmentService(
    runner,
    clock,
    prisma as unknown as PrismaService,
    audit as unknown as AuditWriter,
    events as unknown as EventSequenceWriter,
    scope as unknown as ShipmentScopeResolver,
    tracking as unknown as TrackingNumberGenerator,
  );
  return { service, tx, prisma, audit, events, scope, tracking };
}

describe('ShipmentService.create', () => {
  it('creates the shipment, sequence-1 event, and audit record', async () => {
    const h = harness();
    h.tx.shipment.create.mockResolvedValue(shipmentRow());
    const view = await h.service.create(createDto, ctx, USER);
    expect(view.status).toBe('CREATED');
    expect(view.version).toBe(1);
    expect(h.events.lock).toHaveBeenCalledTimes(1);
    expect(h.events.append).toHaveBeenCalledTimes(1);
    expect(h.audit.append).toHaveBeenCalledTimes(1);
    const appended = h.events.append.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(appended.toStatus).toBe('CREATED');
    expect(appended.fromStatus).toBeNull();
    expect(appended.visibility).toBe('PUBLIC');
  });

  it('rejects identical pickup and delivery before any write', async () => {
    const h = harness();
    await expect(
      h.service.create(
        { ...createDto, deliveryAddress: { ...createDto.pickupAddress } },
        ctx,
        USER,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.tx.shipment.create).not.toHaveBeenCalled();
  });

  it('rejects a principal without a customer profile', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(null);
    await expect(h.service.create(createDto, ctx, USER)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('retries a tracking-number conflict and succeeds on a later candidate', async () => {
    const h = harness();
    h.tx.shipment.create
      .mockRejectedValueOnce(trackingConflict())
      .mockRejectedValueOnce(trackingConflict())
      .mockResolvedValueOnce(shipmentRow());
    const view = await h.service.create(createDto, ctx, USER);
    expect(view.trackingNumber).toBe('ORB-ABCDEF123456');
    expect(h.tracking.candidate).toHaveBeenCalledTimes(3);
  });

  it('returns 503 INTERNAL_ERROR after five conflicting candidates', async () => {
    const h = harness();
    h.tx.shipment.create.mockRejectedValue(trackingConflict());
    await expect(h.service.create(createDto, ctx, USER)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      httpStatus: 503,
    });
    expect(h.tracking.candidate).toHaveBeenCalledTimes(5);
  });

  it('does not retry an unrelated failure', async () => {
    const h = harness();
    h.tx.shipment.create.mockRejectedValue(new Error('database down'));
    await expect(h.service.create(createDto, ctx, USER)).rejects.toThrow('database down');
    expect(h.tracking.candidate).toHaveBeenCalledTimes(1);
  });
});

describe('ShipmentService.update', () => {
  it('replaces supplied values and increments version once', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.tx.shipment.updateMany.mockResolvedValue({ count: 1 });
    h.tx.shipment.findUniqueOrThrow.mockResolvedValue(
      shipmentRow({ version: 2, serviceLevel: 'STANDARD' }),
    );
    const view = await h.service.update(
      SHIPMENT,
      { version: 1, serviceLevel: 'STANDARD' },
      ctx,
      USER,
      'CUSTOMER',
    );
    expect(view.version).toBe(2);
    expect(h.tx.shipment.updateMany.mock.calls[0]?.[0]).toMatchObject({
      where: { id: SHIPMENT, version: 1 },
    });
  });

  it('updates both addresses when supplied', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.tx.shipment.updateMany.mockResolvedValue({ count: 1 });
    h.tx.shipment.findUniqueOrThrow.mockResolvedValue(shipmentRow({ version: 2 }));
    await h.service.update(
      SHIPMENT,
      {
        version: 1,
        package: createDto.package,
        pickupAddress: createDto.pickupAddress,
        deliveryAddress: createDto.deliveryAddress,
      },
      ctx,
      USER,
      'ADMIN',
    );
    expect(h.tx.address.update).toHaveBeenCalledTimes(2);
  });

  it('rejects an empty change set', async () => {
    const h = harness();
    await expect(
      h.service.update(SHIPMENT, { version: 1 }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('returns VERSION_CONFLICT on a stale version', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow({ version: 5 }));
    await expect(
      h.service.update(SHIPMENT, { version: 1, serviceLevel: 'STANDARD' }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('returns VERSION_CONFLICT when the conditional update affects zero rows', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.tx.shipment.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      h.service.update(SHIPMENT, { version: 1, serviceLevel: 'STANDARD' }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('blocks a customer patch outside CREATED and an admin patch past ASSIGNED', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow({ status: 'CONFIRMED' }));
    await expect(
      h.service.update(SHIPMENT, { version: 1, serviceLevel: 'STANDARD' }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });

    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow({ status: 'IN_TRANSIT' }));
    await expect(
      h.service.update(SHIPMENT, { version: 1, serviceLevel: 'STANDARD' }, ctx, USER, 'ADMIN'),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
  });

  it('rejects a courier patch and a non-owner customer patch with 404', async () => {
    const h = harness();
    await expect(
      h.service.update(SHIPMENT, { version: 1, serviceLevel: 'STANDARD' }, ctx, USER, 'COURIER'),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });

    h.scope.factsFor.mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'other',
      ownCustomerId: CUSTOMER,
      ownCourierId: null,
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    });
    await expect(
      h.service.update(SHIPMENT, { version: 1, serviceLevel: 'STANDARD' }, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('rejects an update that makes the addresses identical', async () => {
    const h = harness();
    h.tx.shipment.findUnique.mockResolvedValue(shipmentRow());
    await expect(
      h.service.update(
        SHIPMENT,
        { version: 1, deliveryAddress: { ...createDto.pickupAddress } },
        ctx,
        USER,
        'CUSTOMER',
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('ShipmentService.list', () => {
  it('scopes a customer to its own shipments', async () => {
    const h = harness();
    const result = await h.service.list({}, USER, 'CUSTOMER');
    expect(result).toBeInstanceOf(PaginatedResult);
    const args = h.prisma.shipment.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where.customerId).toBe(CUSTOMER);
    expect(args.orderBy[1]).toEqual({ id: 'desc' });
  });

  it('scopes a courier to any assignment', async () => {
    const h = harness();
    h.scope.profileIds.mockResolvedValue({ customerId: null, courierId: 'courier-1' });
    await h.service.list({}, USER, 'COURIER');
    const args = h.prisma.shipment.findMany.mock.calls[0]?.[0] as {
      where: { assignments?: { some: { courierId: string } } };
    };
    expect(args.where.assignments?.some.courierId).toBe('courier-1');
  });

  it('applies admin identity filters and every declared filter', async () => {
    const h = harness();
    h.scope.profileIds.mockResolvedValue({ customerId: null, courierId: null });
    await h.service.list(
      {
        status: 'CONFIRMED',
        serviceLevel: 'EXPRESS',
        trackingNumber: 'ORB-ABCDEF123456',
        createdFrom: '2026-01-01T00:00:00Z',
        createdTo: '2026-02-01T00:00:00Z',
        estimatedDeliveryFrom: '2026-01-05T00:00:00Z',
        estimatedDeliveryTo: '2026-01-20T00:00:00Z',
        customerId: CUSTOMER,
        courierId: 'courier-9',
        sortBy: 'trackingNumber',
        sortOrder: 'asc',
      },
      USER,
      'ADMIN',
    );
    const args = h.prisma.shipment.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.status).toBe('CONFIRMED');
    expect(args.where.customerId).toBe(CUSTOMER);
    expect(args.where.createdAt).toBeDefined();
    expect(args.where.estimatedDeliveryAt).toBeDefined();
  });

  it('rejects identity filters for a non-ADMIN and reversed ranges', async () => {
    const h = harness();
    await expect(h.service.list({ customerId: CUSTOMER }, USER, 'CUSTOMER')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(
      h.service.list(
        { createdFrom: '2026-05-01T00:00:00Z', createdTo: '2026-01-01T00:00:00Z' },
        USER,
        'ADMIN',
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      h.service.list({ createdFrom: 'not-a-date' }, USER, 'ADMIN'),
    ).rejects.toBeInstanceOf(ApplicationError);
  });
});

describe('ShipmentService reads', () => {
  it('returns the detail view with the resolved disclosure level', async () => {
    const h = harness();
    h.scope.assertReadable.mockReturnValue('LOCALITY');
    const view = await h.service.getById(SHIPMENT, USER, 'COURIER' as Role);
    expect(Object.keys(view.pickupAddress).sort()).toEqual(
      ['city', 'countryCode', 'postalCode', 'stateOrProvince'].sort(),
    );
  });

  it('returns a public-only timeline for an owner', async () => {
    const h = harness();
    h.prisma.deliveryEvent.findMany.mockResolvedValue([
      {
        sequence: 1,
        type: 'STATUS_CHANGED',
        fromStatus: null,
        toStatus: 'CREATED',
        description: 'Shipment created',
        reasonCode: null,
        locationText: null,
        visibility: 'PUBLIC',
        occurredAt: now,
      },
    ]);
    const view = await h.service.timeline(SHIPMENT, USER, 'CUSTOMER');
    expect(view.events).toHaveLength(1);
    const args = h.prisma.deliveryEvent.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Record<string, unknown>;
    };
    expect(args.where.visibility).toBe('PUBLIC');
    expect(args.orderBy).toEqual({ sequence: 'asc' });
  });

  it('includes internal events for an assigned courier or admin', async () => {
    const h = harness();
    h.scope.canSeeInternalEvents.mockReturnValue(true);
    await h.service.timeline(SHIPMENT, USER, 'ADMIN');
    const args = h.prisma.deliveryEvent.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.visibility).toBeUndefined();
  });
});
