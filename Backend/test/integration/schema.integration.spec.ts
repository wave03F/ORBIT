import { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from './prisma-test.helper';
import { translatePersistenceError } from '../../src/persistence/persistence-error.translator';

/**
 * Task 2.11 — PostgreSQL schema and migration integration tests. Verifies
 * relations, FK behavior, unique and partial-unique constraints, CHECK
 * constraints, triggers, and persistence error translation against a real
 * PostgreSQL 16 database with the committed migrations applied.
 */
describe('Schema and migration integration', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  async function makeAdmin(email = 'admin@orbit.local') {
    return prisma.user.create({
      data: {
        email,
        passwordHash: 'x'.repeat(60),
        firstName: 'Admin',
        lastName: 'User',
        phone: `+1${Math.floor(1000000000 + Math.random() * 8999999999)}`,
        role: 'ADMIN',
      },
    });
  }

  async function makeCustomer(email = 'cust@orbit.local') {
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: 'x'.repeat(60),
        firstName: 'Cust',
        lastName: 'Omer',
        phone: `+1${Math.floor(1000000000 + Math.random() * 8999999999)}`,
        role: 'CUSTOMER',
      },
    });
    const customer = await prisma.customer.create({ data: { userId: user.id } });
    return { user, customer };
  }

  it('assigns a server-generated UUID primary key', async () => {
    const admin = await makeAdmin();
    expect(admin.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('enforces unique normalized email', async () => {
    await makeAdmin('dup@orbit.local');
    await expect(makeAdmin('dup@orbit.local')).rejects.toBeDefined();
  });

  it('rejects a non-normalized email via CHECK constraint', async () => {
    await expect(
      prisma.user.create({
        data: {
          email: 'UPPER@orbit.local',
          passwordHash: 'x'.repeat(60),
          firstName: 'A',
          lastName: 'B',
          phone: '+10000000000',
          role: 'ADMIN',
        },
      }),
    ).rejects.toBeDefined();
  });

  it('rejects an invalid E.164 phone via CHECK constraint', async () => {
    await expect(
      prisma.user.create({
        data: {
          email: 'phone@orbit.local',
          passwordHash: 'x'.repeat(60),
          firstName: 'A',
          lastName: 'B',
          phone: '12345',
          role: 'ADMIN',
        },
      }),
    ).rejects.toBeDefined();
  });

  it('enforces the customer-role trigger at commit', async () => {
    const admin = await makeAdmin('wrongrole@orbit.local');
    // admin is not a CUSTOMER; creating a Customer profile must fail.
    await expect(prisma.customer.create({ data: { userId: admin.id } })).rejects.toBeDefined();
  });

  it('enforces the courier employee-code pattern', async () => {
    const user = await prisma.user.create({
      data: {
        email: 'cour@orbit.local',
        passwordHash: 'x'.repeat(60),
        firstName: 'C',
        lastName: 'R',
        phone: '+10000000002',
        role: 'COURIER',
      },
    });
    await expect(
      prisma.courier.create({
        data: { userId: user.id, employeeCode: 'BAD-CODE', vehicleType: 'VAN' },
      }),
    ).rejects.toBeDefined();
  });

  it('enforces one address per (shipmentId, kind)', async () => {
    const { customer } = await makeCustomer();
    const shipment = await prisma.shipment.create({
      data: {
        trackingNumber: 'ORB-AAAAAAAAAAAA',
        customerId: customer.id,
        status: 'CREATED',
        serviceLevel: 'STANDARD',
        description: 'parcel',
        weightGrams: 100,
        lengthMm: 10,
        widthMm: 10,
        heightMm: 10,
        declaredValueCents: 0,
        currency: 'USD',
      },
    });
    const pickup = {
      shipmentId: shipment.id,
      kind: 'PICKUP' as const,
      contactName: 'A',
      contactPhone: '+10000000001',
      line1: 'L1',
      city: 'C',
      stateOrProvince: 'S',
      postalCode: 'P',
      countryCode: 'US',
    };
    const delivery = { ...pickup, kind: 'DELIVERY' as const };
    // A duplicate (shipmentId, kind) must violate the unique index. The
    // immediate unique check fires before any deferred pair trigger.
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.address.create({ data: pickup });
        await tx.address.create({ data: delivery });
        await tx.address.create({ data: pickup });
      }),
    ).rejects.toBeDefined();
  });

  it('enforces the partial unique active-assignment constraint', async () => {
    const { customer } = await makeCustomer();
    const admin = await makeAdmin();
    const courierUser = await prisma.user.create({
      data: {
        email: 'c2@orbit.local',
        passwordHash: 'x'.repeat(60),
        firstName: 'C',
        lastName: 'R',
        phone: '+10000000003',
        role: 'COURIER',
      },
    });
    const courier = await prisma.courier.create({
      data: { userId: courierUser.id, employeeCode: 'ORB-C-AAAAAA', vehicleType: 'VAN' },
    });
    const shipment = await prisma.shipment.create({
      data: {
        trackingNumber: 'ORB-BBBBBBBBBBBB',
        customerId: customer.id,
        status: 'CONFIRMED',
        serviceLevel: 'STANDARD',
        description: 'parcel',
        weightGrams: 100,
        lengthMm: 10,
        widthMm: 10,
        heightMm: 10,
        declaredValueCents: 0,
        currency: 'USD',
      },
    });
    await prisma.assignment.create({
      data: {
        shipmentId: shipment.id,
        courierId: courier.id,
        assignedByUserId: admin.id,
        assignedAt: new Date(),
      },
    });
    // A second active assignment for the same shipment must violate the
    // partial unique index and translate to ASSIGNMENT_CONFLICT.
    let translatedCode: string | undefined;
    try {
      await prisma.assignment.create({
        data: {
          shipmentId: shipment.id,
          courierId: courier.id,
          assignedByUserId: admin.id,
          assignedAt: new Date(),
        },
      });
    } catch (error) {
      translatedCode = translatePersistenceError(error)?.code;
    }
    expect(translatedCode).toBe('ASSIGNMENT_CONFLICT');
  });

  it('rejects a physical delete that violates a restrictive FK', async () => {
    const { user, customer } = await makeCustomer('restrict@orbit.local');
    await prisma.shipment.create({
      data: {
        trackingNumber: 'ORB-CCCCCCCCCCCC',
        customerId: customer.id,
        status: 'CREATED',
        serviceLevel: 'STANDARD',
        description: 'parcel',
        weightGrams: 100,
        lengthMm: 10,
        widthMm: 10,
        heightMm: 10,
        declaredValueCents: 0,
        currency: 'USD',
      },
    });
    // Deleting the customer (referenced by a shipment) must be rejected.
    await expect(prisma.customer.delete({ where: { id: customer.id } })).rejects.toBeDefined();
    // Deleting the user (referenced by the customer) must be rejected.
    await expect(prisma.user.delete({ where: { id: user.id } })).rejects.toBeDefined();
  });

  it('translates a unique email violation to DUPLICATE_RESOURCE', async () => {
    await makeAdmin('dupe2@orbit.local');
    let code: string | undefined;
    try {
      await makeAdmin('dupe2@orbit.local');
    } catch (error) {
      code = translatePersistenceError(error)?.code;
    }
    expect(code).toBe('DUPLICATE_RESOURCE');
  });

  it('exposes every model and enum through the generated client', async () => {
    // Smoke-check that each delegate exists and is queryable.
    await expect(prisma.user.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.customer.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.courier.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.shipment.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.address.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.refreshToken.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.deliveryEvent.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.assignment.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.courierLocation.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.notification.count()).resolves.toBeGreaterThanOrEqual(0);
    await expect(prisma.audit.count()).resolves.toBeGreaterThanOrEqual(0);
  });
});
