import { AdminQueryService } from './admin-query.service';
import { PaginatedResult } from '../common/contracts/envelope';
import type { PrismaService } from '../persistence/prisma.service';

const now = new Date('2026-07-01T00:00:00.000Z');
const USER = 'aaaa7777-8888-4999-8aaa-aaaaaaaaaaaa';

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: USER,
    email: 'target@example.com',
    passwordHash: 'secret-hash',
    firstName: 'Tar',
    lastName: 'Get',
    phone: '+15550000001',
    role: 'CUSTOMER' as const,
    isActive: true,
    tokenVersion: 2,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function harness() {
  const prisma = {
    user: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
    },
    audit: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const service = new AdminQueryService(prisma as unknown as PrismaService);
  return { service, prisma };
}

describe('AdminQueryService.listUsers', () => {
  it('returns User_View values with no credential or token field', async () => {
    const h = harness();
    h.prisma.user.count.mockResolvedValue(1);
    h.prisma.user.findMany.mockResolvedValue([userRow()]);
    const result = await h.service.listUsers({});
    expect(result).toBeInstanceOf(PaginatedResult);
    const serialized = JSON.stringify(result.items);
    expect(serialized).not.toContain('secret-hash');
    expect(serialized).not.toContain('tokenVersion');
  });

  it('applies role, activity, created range, and search filters', async () => {
    const h = harness();
    await h.service.listUsers({
      role: 'COURIER',
      isActive: true,
      createdFrom: '2026-01-01T00:00:00Z',
      createdTo: '2026-02-01T00:00:00Z',
      search: 'tar',
    });
    const args = h.prisma.user.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.role).toBe('COURIER');
    expect(args.where.isActive).toBe(true);
    expect(args.where.createdAt).toBeDefined();
    expect(args.where.OR).toHaveLength(4);
  });

  it.each([
    ['createdAt', { createdAt: 'desc' }],
    ['email', { email: 'desc' }],
    ['firstName', { firstName: 'desc' }],
    ['role', { role: 'desc' }],
    ['isActive', { isActive: 'desc' }],
  ])('orders by %s with an id tie-break', async (sortBy, expected) => {
    const h = harness();
    await h.service.listUsers({ sortBy: sortBy as 'createdAt' });
    const args = h.prisma.user.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy[0]).toEqual(expected);
    expect(args.orderBy[1]).toEqual({ id: 'desc' });
  });

  it('rejects a reversed created range and a malformed timestamp', async () => {
    const h = harness();
    await expect(
      h.service.listUsers({
        createdFrom: '2026-05-01T00:00:00Z',
        createdTo: '2026-01-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(h.service.listUsers({ createdFrom: 'nope' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(h.prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe('AdminQueryService.getUser', () => {
  it('returns the user plus a related customer profile', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue({
      ...userRow(),
      customer: { id: 'customer-1', companyName: 'Acme', createdAt: now, updatedAt: now },
      courier: null,
    });
    const detail = await h.service.getUser(USER);
    expect(detail.customer?.companyName).toBe('Acme');
    expect(detail.courier).toBeNull();
  });

  it('returns the user plus a related courier profile', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue({
      ...userRow({ role: 'COURIER' }),
      customer: null,
      courier: {
        id: 'courier-1',
        employeeCode: 'ORB-C-AAA111',
        vehicleType: 'VAN',
        vehiclePlate: null,
        isAvailable: true,
        createdAt: now,
        updatedAt: now,
      },
    });
    const detail = await h.service.getUser(USER);
    expect(detail.courier?.employeeCode).toBe('ORB-C-AAA111');
    expect(detail.customer).toBeNull();
  });

  it('404s for an absent user', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(null);
    await expect(h.service.getUser(USER)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });
});

describe('AdminQueryService.listAuditLogs', () => {
  it('projects exactly the administrative audit keys', async () => {
    const h = harness();
    h.prisma.audit.count.mockResolvedValue(1);
    h.prisma.audit.findMany.mockResolvedValue([
      {
        id: 'audit-1',
        actorUserId: USER,
        action: 'auth.login',
        entityType: 'User',
        entityId: USER,
        requestId: 'req-1',
        beforeState: null,
        afterState: { ok: true },
        createdAt: now,
      },
    ]);
    const result = await h.service.listAuditLogs({});
    expect(Object.keys(result.items[0] ?? {}).sort()).toEqual(
      [
        'action',
        'actorUserId',
        'afterState',
        'beforeState',
        'createdAt',
        'entityId',
        'entityType',
        'id',
        'requestId',
      ].sort(),
    );
    // ipAddress and userAgent are never selected or returned.
    expect(JSON.stringify(result.items)).not.toContain('ipAddress');
    expect(JSON.stringify(result.items)).not.toContain('userAgent');
  });

  it('applies every declared audit filter', async () => {
    const h = harness();
    await h.service.listAuditLogs({
      actorUserId: USER,
      action: 'auth.login',
      entityType: 'User',
      entityId: USER,
      requestId: 'req-1',
      createdFrom: '2026-01-01T00:00:00Z',
      createdTo: '2026-02-01T00:00:00Z',
    });
    const args = h.prisma.audit.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.actorUserId).toBe(USER);
    expect(args.where.action).toBe('auth.login');
    expect(args.where.entityType).toBe('User');
    expect(args.where.entityId).toBe(USER);
    expect(args.where.requestId).toBe('req-1');
    expect(args.where.createdAt).toBeDefined();
  });

  it.each([
    ['createdAt', { createdAt: 'desc' }],
    ['action', { action: 'desc' }],
    ['entityType', { entityType: 'desc' }],
  ])('orders audit rows by %s with an id tie-break', async (sortBy, expected) => {
    const h = harness();
    await h.service.listAuditLogs({ sortBy: sortBy as 'createdAt' });
    const args = h.prisma.audit.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy[0]).toEqual(expected);
    expect(args.orderBy[1]).toEqual({ id: 'desc' });
  });

  it('rejects a reversed audit date range', async () => {
    const h = harness();
    await expect(
      h.service.listAuditLogs({
        createdFrom: '2026-05-01T00:00:00Z',
        createdTo: '2026-01-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
