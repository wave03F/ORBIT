import { CustomerService } from './customer.service';
import { ApplicationError } from '../common/errors/application-error';
import { PaginatedResult } from '../common/contracts/envelope';
import type { AuditWriter } from '../audit/audit.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { PasswordHasher } from '../auth/crypto/password-hasher.port';
import type { RequestContext } from '../common/contracts/request-context';
import type { CustomerView } from '../auth/views/user-view';

const now = new Date('2026-03-01T00:00:00.000Z');
const ACTOR = '9f1d4e0c-2a7b-4f3d-8c1e-5b6a7d8e9f01';

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    email: 'c@example.com',
    passwordHash: 'hash',
    firstName: 'Cust',
    lastName: 'Omer',
    phone: '+15550000010',
    role: 'CUSTOMER' as const,
    isActive: true,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    userId: userRow().id,
    companyName: 'Acme',
    createdAt: now,
    updatedAt: now,
    user: userRow(),
    ...overrides,
  };
}

const ctx: RequestContext = {
  requestId: 'req-2',
  receivedAt: now,
  method: 'POST',
  path: '/api/v1/customers',
  sourceIp: '203.0.113.10',
  userAgent: null,
  principal: null,
};

function harness() {
  const tx = {
    user: { create: jest.fn() },
    customer: { findUnique: jest.fn(), update: jest.fn() },
    audit: { create: jest.fn() },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = {
    customer: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  };
  const hasher: PasswordHasher = {
    hash: jest.fn().mockResolvedValue('$2b$12$hash'),
    verify: jest.fn(),
    verifyDummy: jest.fn(),
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const service = new CustomerService(
    runner,
    hasher,
    prisma as unknown as PrismaService,
    audit as unknown as AuditWriter,
  );
  return { service, tx, prisma, hasher, audit };
}

describe('CustomerService self-service', () => {
  it('returns the Customer_View for the authenticated user', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(customerRow());
    const view = await h.service.getMine(userRow().id);
    expect(view.companyName).toBe('Acme');
    expect(view.user.email).toBe('c@example.com');
  });

  it('throws RESOURCE_NOT_FOUND when no profile exists', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(null);
    await expect(h.service.getMine('nobody')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('updates companyName and audits it', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(customerRow());
    h.tx.customer.findUnique.mockResolvedValue(customerRow());
    h.tx.customer.update.mockResolvedValue(customerRow({ companyName: 'New Co' }));
    const view = await h.service.updateMine(userRow().id, { companyName: 'New Co' }, ctx);
    expect(view.companyName).toBe('New Co');
    expect(h.audit.append).toHaveBeenCalledTimes(1);
  });

  it('accepts null to clear companyName', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(customerRow());
    h.tx.customer.findUnique.mockResolvedValue(customerRow());
    h.tx.customer.update.mockResolvedValue(customerRow({ companyName: null }));
    const view = await h.service.updateMine(userRow().id, { companyName: null }, ctx);
    expect(view.companyName).toBeNull();
  });

  it('throws when the self profile is missing on update', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(null);
    await expect(h.service.updateMine('nobody', { companyName: 'X' }, ctx)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });
});

describe('CustomerService admin operations', () => {
  it('creates an active CUSTOMER with a hashed password and no tokens', async () => {
    const h = harness();
    h.tx.user.create.mockResolvedValue({ ...userRow(), customer: customerRow() });
    const view = await h.service.createByAdmin(
      {
        email: 'New@Example.com',
        password: 'Str0ng!pass',
        firstName: 'New',
        lastName: 'Customer',
        phone: '+15550000011',
      },
      ctx,
      ACTOR,
    );
    expect(h.hasher.hash).toHaveBeenCalledWith('Str0ng!pass');
    expect(view.user.role).toBe('CUSTOMER');
    const createArg = h.tx.user.create.mock.calls[0]?.[0] as {
      data: { email: string; role: string; tokenVersion: number };
    };
    expect(createArg.data.email).toBe('new@example.com');
    expect(createArg.data.tokenVersion).toBe(0);
  });

  it('fails when the nested profile is unexpectedly absent', async () => {
    const h = harness();
    h.tx.user.create.mockResolvedValue({ ...userRow(), customer: null });
    await expect(
      h.service.createByAdmin(
        {
          email: 'x@example.com',
          password: 'Str0ng!pass',
          firstName: 'X',
          lastName: 'Y',
          phone: '+15550000012',
        },
        ctx,
        ACTOR,
      ),
    ).rejects.toBeInstanceOf(ApplicationError);
  });

  it('lists with filters, search, and deterministic ordering', async () => {
    const h = harness();
    h.prisma.customer.count.mockResolvedValue(1);
    h.prisma.customer.findMany.mockResolvedValue([customerRow()]);
    const result = await h.service.list({
      page: 2,
      limit: 5,
      sortOrder: 'asc',
      sortBy: 'companyName',
      isActive: true,
      search: 'acme',
      createdFrom: new Date('2026-01-01T00:00:00Z'),
      createdTo: new Date('2026-02-01T00:00:00Z'),
    });
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result.pagination.page).toBe(2);
    const args = h.prisma.customer.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
      skip: number;
      take: number;
      where: Record<string, unknown>;
    };
    expect(args.skip).toBe(5);
    expect(args.take).toBe(5);
    expect(args.orderBy[1]).toEqual({ id: 'asc' });
    expect(args.where.OR).toBeDefined();
  });

  it.each([
    ['createdAt', { createdAt: 'desc' }],
    ['email', { user: { email: 'desc' } }],
    ['firstName', { user: { firstName: 'desc' } }],
    ['companyName', { companyName: 'desc' }],
  ])('orders by %s with an id tie-break', async (sortBy, expected) => {
    const h = harness();
    h.prisma.customer.count.mockResolvedValue(0);
    h.prisma.customer.findMany.mockResolvedValue([]);
    await h.service.list({ sortBy: sortBy as 'createdAt' });
    const args = h.prisma.customer.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy[0]).toEqual(expected);
    expect(args.orderBy[1]).toEqual({ id: 'desc' });
  });

  it('rejects a reversed created date range before querying', async () => {
    const h = harness();
    await expect(
      h.service.list({
        createdFrom: new Date('2026-02-01T00:00:00Z'),
        createdTo: new Date('2026-01-01T00:00:00Z'),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.prisma.customer.findMany).not.toHaveBeenCalled();
  });

  it('reads and updates a customer by id, and 404s when absent', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValueOnce(customerRow());
    const view: CustomerView = await h.service.getById(customerRow().id);
    expect(view.id).toBe(customerRow().id);

    h.prisma.customer.findUnique.mockResolvedValueOnce(null);
    await expect(h.service.getById('missing')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });

    h.prisma.customer.findUnique.mockResolvedValueOnce(customerRow());
    h.tx.customer.findUnique.mockResolvedValue(customerRow());
    h.tx.customer.update.mockResolvedValue(customerRow({ companyName: 'Admin Co' }));
    const updated = await h.service.updateById(
      customerRow().id,
      { companyName: 'Admin Co' },
      ctx,
      ACTOR,
    );
    expect(updated.companyName).toBe('Admin Co');

    h.prisma.customer.findUnique.mockResolvedValueOnce(null);
    await expect(
      h.service.updateById('missing', { companyName: 'X' }, ctx, ACTOR),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('throws when the row vanishes inside the update transaction', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(customerRow());
    h.tx.customer.findUnique.mockResolvedValue(null);
    await expect(
      h.service.updateById(customerRow().id, { companyName: 'X' }, ctx, ACTOR),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });
});
