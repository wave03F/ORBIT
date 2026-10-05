import { CourierService } from './courier.service';
import { ApplicationError } from '../common/errors/application-error';
import { PaginatedResult } from '../common/contracts/envelope';
import type { AuditWriter } from '../audit/audit.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { PasswordHasher } from '../auth/crypto/password-hasher.port';
import type { RequestContext } from '../common/contracts/request-context';

const now = new Date('2026-03-01T00:00:00.000Z');
const ACTOR = '9f1d4e0c-2a7b-4f3d-8c1e-5b6a7d8e9f01';

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '22222222-3333-4444-8555-666666666666',
    email: 'courier@example.com',
    passwordHash: 'hash',
    firstName: 'Cour',
    lastName: 'Ier',
    phone: '+15550000020',
    role: 'COURIER' as const,
    isActive: true,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function courierRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
    userId: userRow().id,
    employeeCode: 'ORB-C-ABC123',
    vehicleType: 'VAN',
    vehiclePlate: 'ORBIT-1',
    isAvailable: true,
    createdAt: now,
    updatedAt: now,
    user: userRow(),
    ...overrides,
  };
}

const ctx: RequestContext = {
  requestId: 'req-3',
  receivedAt: now,
  method: 'POST',
  path: '/api/v1/couriers',
  sourceIp: '203.0.113.11',
  userAgent: 'jest',
  principal: null,
};

function harness() {
  const tx = {
    user: { create: jest.fn() },
    courier: { findUnique: jest.fn(), update: jest.fn() },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = {
    courier: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  };
  const hasher: PasswordHasher = {
    hash: jest.fn().mockResolvedValue('$2b$12$hash'),
    verify: jest.fn(),
    verifyDummy: jest.fn(),
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const service = new CourierService(
    runner,
    hasher,
    prisma as unknown as PrismaService,
    audit as unknown as AuditWriter,
  );
  return { service, tx, prisma, hasher, audit };
}

const createDto = {
  email: 'New@Example.com',
  password: 'Str0ng!pass',
  firstName: 'New',
  lastName: 'Courier',
  phone: '+15550000021',
  employeeCode: 'ORB-C-NEW001',
  vehicleType: 'VAN' as const,
};

describe('CourierService.createByAdmin', () => {
  it('creates an active COURIER with isAvailable true and zero tokens', async () => {
    const h = harness();
    h.tx.user.create.mockResolvedValue({ ...userRow(), courier: courierRow() });
    const view = await h.service.createByAdmin(createDto, ctx, ACTOR);
    expect(h.hasher.hash).toHaveBeenCalledWith('Str0ng!pass');
    expect(view.isAvailable).toBe(true);
    const args = h.tx.user.create.mock.calls[0]?.[0] as {
      data: { email: string; role: string; courier: { create: { isAvailable: boolean } } };
    };
    expect(args.data.email).toBe('new@example.com');
    expect(args.data.role).toBe('COURIER');
    expect(args.data.courier.create.isAvailable).toBe(true);
  });

  it('stores a null vehicle plate when omitted', async () => {
    const h = harness();
    h.tx.user.create.mockResolvedValue({
      ...userRow(),
      courier: courierRow({ vehiclePlate: null }),
    });
    const view = await h.service.createByAdmin(createDto, ctx, ACTOR);
    expect(view.vehiclePlate).toBeNull();
  });

  it('fails when the nested courier profile is absent', async () => {
    const h = harness();
    h.tx.user.create.mockResolvedValue({ ...userRow(), courier: null });
    await expect(h.service.createByAdmin(createDto, ctx, ACTOR)).rejects.toBeInstanceOf(
      ApplicationError,
    );
  });
});

describe('CourierService self-service', () => {
  it('returns the Courier_View for the authenticated courier', async () => {
    const h = harness();
    h.prisma.courier.findUnique.mockResolvedValue(courierRow());
    const view = await h.service.getMine(userRow().id);
    expect(view.employeeCode).toBe('ORB-C-ABC123');
  });

  it('404s when no courier profile exists', async () => {
    const h = harness();
    h.prisma.courier.findUnique.mockResolvedValue(null);
    await expect(h.service.getMine('nobody')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('toggles availability and audits the change', async () => {
    const h = harness();
    h.prisma.courier.findUnique.mockResolvedValue(courierRow());
    h.tx.courier.update.mockResolvedValue(courierRow({ isAvailable: false }));
    const view = await h.service.setAvailability(userRow().id, { isAvailable: false }, ctx);
    expect(view.isAvailable).toBe(false);
    expect(h.tx.courier.update.mock.calls[0]?.[0]).toMatchObject({
      data: { isAvailable: false },
    });
    expect(h.audit.append).toHaveBeenCalledTimes(1);
  });

  it('404s when toggling availability without a profile', async () => {
    const h = harness();
    h.prisma.courier.findUnique.mockResolvedValue(null);
    await expect(
      h.service.setAvailability('nobody', { isAvailable: true }, ctx),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });
});

describe('CourierService admin collection and update', () => {
  it('applies every declared filter and deterministic ordering', async () => {
    const h = harness();
    h.prisma.courier.count.mockResolvedValue(1);
    h.prisma.courier.findMany.mockResolvedValue([courierRow()]);
    const result = await h.service.list({
      page: 1,
      limit: 25,
      sortOrder: 'asc',
      sortBy: 'employeeCode',
      isActive: true,
      isAvailable: true,
      vehicleType: 'VAN',
      search: 'orb',
      createdFrom: new Date('2026-01-01T00:00:00Z'),
      createdTo: new Date('2026-02-01T00:00:00Z'),
    });
    expect(result).toBeInstanceOf(PaginatedResult);
    const args = h.prisma.courier.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where.isAvailable).toBe(true);
    expect(args.where.vehicleType).toBe('VAN');
    expect(args.where.user).toEqual({ isActive: true });
    expect(args.where.OR).toBeDefined();
    expect(args.orderBy[1]).toEqual({ id: 'asc' });
  });

  it.each([
    ['createdAt', { createdAt: 'desc' }],
    ['employeeCode', { employeeCode: 'desc' }],
    ['firstName', { user: { firstName: 'desc' } }],
    ['isAvailable', { isAvailable: 'desc' }],
  ])('orders by %s with an id tie-break', async (sortBy, expected) => {
    const h = harness();
    h.prisma.courier.count.mockResolvedValue(0);
    h.prisma.courier.findMany.mockResolvedValue([]);
    await h.service.list({ sortBy: sortBy as 'createdAt' });
    const args = h.prisma.courier.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy[0]).toEqual(expected);
  });

  it('rejects a reversed created date range before querying', async () => {
    const h = harness();
    await expect(
      h.service.list({
        createdFrom: new Date('2026-03-01T00:00:00Z'),
        createdTo: new Date('2026-01-01T00:00:00Z'),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.prisma.courier.findMany).not.toHaveBeenCalled();
  });

  it('reads a courier by id and 404s when absent', async () => {
    const h = harness();
    h.prisma.courier.findUnique.mockResolvedValueOnce(courierRow());
    await expect(h.service.getById(courierRow().id)).resolves.toMatchObject({
      employeeCode: 'ORB-C-ABC123',
    });
    h.prisma.courier.findUnique.mockResolvedValueOnce(null);
    await expect(h.service.getById('missing')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('updates only the supplied fields', async () => {
    const h = harness();
    h.tx.courier.findUnique.mockResolvedValue(courierRow());
    h.tx.courier.update.mockResolvedValue(courierRow({ vehicleType: 'TRUCK' }));
    const view = await h.service.updateById(courierRow().id, { vehicleType: 'TRUCK' }, ctx, ACTOR);
    expect(view.vehicleType).toBe('TRUCK');
    expect(h.tx.courier.update.mock.calls[0]?.[0]).toMatchObject({
      data: { vehicleType: 'TRUCK' },
    });
  });

  it('passes all three updatable fields when supplied', async () => {
    const h = harness();
    h.tx.courier.findUnique.mockResolvedValue(courierRow());
    h.tx.courier.update.mockResolvedValue(courierRow());
    await h.service.updateById(
      courierRow().id,
      { employeeCode: 'ORB-C-ZZZ999', vehicleType: 'CAR', vehiclePlate: 'NEW-1' },
      ctx,
      ACTOR,
    );
    expect(h.tx.courier.update.mock.calls[0]?.[0]).toMatchObject({
      data: { employeeCode: 'ORB-C-ZZZ999', vehicleType: 'CAR', vehiclePlate: 'NEW-1' },
    });
  });

  it('rejects an empty update and 404s when the row is absent', async () => {
    const h = harness();
    await expect(h.service.updateById(courierRow().id, {}, ctx, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    h.tx.courier.findUnique.mockResolvedValue(null);
    await expect(
      h.service.updateById('missing', { vehicleType: 'CAR' }, ctx, ACTOR),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });
});
