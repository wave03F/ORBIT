import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG } from '../../src/config/app-config';
import { loadAppConfig } from '../../src/config/config.loader';
import { PrismaService } from '../../src/persistence/prisma.service';
import { createTestPrisma, resetDatabase } from '../integration/prisma-test.helper';
import { resetRateLimits } from './rate-limit.helper';

interface Envelope {
  success: boolean;
  data?: Record<string, unknown>;
  error?: { code: string };
  meta?: { pagination?: Record<string, unknown> };
}

interface ListEnvelope {
  success: boolean;
  data: Array<Record<string, unknown>>;
  meta: { pagination: Record<string, unknown> };
}

describe('Phase 4 profiles and administration E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let adminToken = '';
  let customerToken = '';
  let courierToken = '';

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    await resetDatabase(resetClient);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(loadAppConfig())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['api/docs'] });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
        forbidUnknownValues: true,
      }),
    );
    prisma = app.get(PrismaService);
    await app.init();
    resetRateLimits(app);

    // A CUSTOMER via public registration.
    const customer = await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p4.customer@example.com',
        password: 'Str0ng!pass',
        firstName: 'Phase4',
        lastName: 'Customer',
        phone: '+15551110001',
        companyName: 'Initial Co',
      })
      .expect(201);
    customerToken = (customer.body as Envelope).data?.accessToken as string;

    // An ADMIN created directly, then logged in.
    const adminReg = await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p4.admin@example.com',
        password: 'Str0ng!pass',
        firstName: 'Phase4',
        lastName: 'Admin',
        phone: '+15551110002',
      })
      .expect(201);
    expect((adminReg.body as Envelope).success).toBe(true);
    await prisma.user.update({
      where: { email: 'p4.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    await prisma.customer.deleteMany({ where: { user: { email: 'p4.admin@example.com' } } });
    const adminLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p4.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;
  }, 120000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('user self-service', () => {
    it('returns the exact User_View with no credential fields', async () => {
      const res = await http()
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      const user = (res.body as Envelope).data as Record<string, unknown>;
      expect(Object.keys(user).sort()).toEqual(
        [
          'createdAt',
          'email',
          'firstName',
          'id',
          'isActive',
          'lastLoginAt',
          'lastName',
          'phone',
          'role',
          'updatedAt',
        ].sort(),
      );
    });

    it('updates only supplied fields and preserves omitted ones', async () => {
      const before = await http()
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      const originalLast = ((before.body as Envelope).data as Record<string, unknown>)
        .lastName as string;

      const res = await http()
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ firstName: 'Renamed' })
        .expect(200);
      const user = (res.body as Envelope).data as Record<string, unknown>;
      expect(user.firstName).toBe('Renamed');
      expect(user.lastName).toBe(originalLast);
    });

    it('rejects an empty object and immutable or unknown fields', async () => {
      await http()
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({})
        .expect(400);
      await http()
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ email: 'new@example.com' })
        .expect(400);
      await http()
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ role: 'ADMIN' })
        .expect(400);
      await http()
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ tokenVersion: 5 })
        .expect(400);
    });

    it('returns 409 when a phone duplicates another user', async () => {
      const res = await http()
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ phone: '+15551110002' })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('DUPLICATE_RESOURCE');
    });
  });

  describe('customer profiles and administration', () => {
    it('lets a CUSTOMER read and update only companyName', async () => {
      const mine = await http()
        .get('/api/v1/customers/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(((mine.body as Envelope).data as Record<string, unknown>).companyName).toBe(
        'Initial Co',
      );

      const updated = await http()
        .patch('/api/v1/customers/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ companyName: 'Renamed Co' })
        .expect(200);
      expect(((updated.body as Envelope).data as Record<string, unknown>).companyName).toBe(
        'Renamed Co',
      );

      // Null clears the company name.
      const cleared = await http()
        .patch('/api/v1/customers/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ companyName: null })
        .expect(200);
      expect(((cleared.body as Envelope).data as Record<string, unknown>).companyName).toBeNull();
    });

    it('rejects an omitted companyName or an extra field', async () => {
      await http()
        .patch('/api/v1/customers/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({})
        .expect(400);
      await http()
        .patch('/api/v1/customers/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ companyName: 'X', extra: 1 })
        .expect(400);
    });

    it('denies customer administration to non-ADMIN roles', async () => {
      const forbidden = await http()
        .get('/api/v1/customers')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
      expect((forbidden.body as Envelope).error?.code).toBe('FORBIDDEN');
    });

    it('creates a customer as ADMIN with no tokens and supports filters', async () => {
      const created = await http()
        .post('/api/v1/customers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'p4.managed@example.com',
          password: 'Str0ng!pass',
          firstName: 'Managed',
          lastName: 'Customer',
          phone: '+15551110003',
          companyName: 'Managed Co',
        })
        .expect(201);
      const body = created.body as Envelope;
      const data = body.data as Record<string, unknown>;
      expect(data.accessToken).toBeUndefined();
      expect(data.refreshToken).toBeUndefined();
      expect((data.user as Record<string, unknown>).role).toBe('CUSTOMER');
      expect(
        await prisma.refreshToken.count({ where: { user: { email: 'p4.managed@example.com' } } }),
      ).toBe(0);
      // Customer creation creates no shipment-side rows (Requirement 4.2.14).
      expect(await prisma.shipment.count()).toBe(0);

      const duplicate = await http()
        .post('/api/v1/customers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'p4.managed@example.com',
          password: 'Str0ng!pass',
          firstName: 'Dup',
          lastName: 'Customer',
          phone: '+15551110009',
        })
        .expect(409);
      expect((duplicate.body as Envelope).error?.code).toBe('DUPLICATE_RESOURCE');

      const searched = await http()
        .get('/api/v1/customers?search=managed&sortBy=companyName&sortOrder=asc&limit=10')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const list = searched.body as ListEnvelope;
      expect(list.data.length).toBeGreaterThanOrEqual(1);
      expect(list.meta.pagination.limit).toBe(10);
      expect(list.meta.pagination.page).toBe(1);
    });

    it('validates list query boundaries and reversed date ranges', async () => {
      await http()
        .get('/api/v1/customers?limit=101')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/customers?page=0')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/customers?sortBy=unknownField')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/customers?createdFrom=2026-02-01T00:00:00Z&createdTo=2026-01-01T00:00:00Z')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('returns 400 for a malformed id and 404 for an absent customer', async () => {
      await http()
        .get('/api/v1/customers/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      const absent = await http()
        .get('/api/v1/customers/11111111-1111-4111-8111-111111111111')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
      expect((absent.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });
  });

  describe('courier profiles, availability, and administration', () => {
    let courierId = '';

    it('creates a courier as ADMIN with isAvailable true and no tokens', async () => {
      const created = await http()
        .post('/api/v1/couriers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'p4.courier@example.com',
          password: 'Str0ng!pass',
          firstName: 'Phase4',
          lastName: 'Courier',
          phone: '+15551110004',
          employeeCode: 'ORB-C-P40001',
          vehicleType: 'VAN',
          vehiclePlate: 'orbit-p4',
        })
        .expect(201);
      const data = (created.body as Envelope).data as Record<string, unknown>;
      courierId = data.id as string;
      expect(data.isAvailable).toBe(true);
      expect(data.vehiclePlate).toBe('ORBIT-P4');
      expect(data.accessToken).toBeUndefined();
      expect(
        await prisma.refreshToken.count({ where: { user: { email: 'p4.courier@example.com' } } }),
      ).toBe(0);

      const login = await http()
        .post('/api/v1/auth/login')
        .send({ email: 'p4.courier@example.com', password: 'Str0ng!pass' })
        .expect(200);
      courierToken = (login.body as Envelope).data?.accessToken as string;
    });

    it('rejects a duplicate employee code with 409', async () => {
      const res = await http()
        .post('/api/v1/couriers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'p4.courier2@example.com',
          password: 'Str0ng!pass',
          firstName: 'Second',
          lastName: 'Courier',
          phone: '+15551110005',
          employeeCode: 'ORB-C-P40001',
          vehicleType: 'CAR',
        })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('DUPLICATE_RESOURCE');
    });

    it('rejects a malformed employee code and vehicle type', async () => {
      await http()
        .post('/api/v1/couriers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'p4.bad@example.com',
          password: 'Str0ng!pass',
          firstName: 'Bad',
          lastName: 'Code',
          phone: '+15551110006',
          employeeCode: 'BAD-CODE',
          vehicleType: 'VAN',
        })
        .expect(400);
      await http()
        .post('/api/v1/couriers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'p4.bad2@example.com',
          password: 'Str0ng!pass',
          firstName: 'Bad',
          lastName: 'Vehicle',
          phone: '+15551110007',
          employeeCode: 'ORB-C-P40002',
          vehicleType: 'SPACESHIP',
        })
        .expect(400);
    });

    it('lets a COURIER read its profile and toggle only availability', async () => {
      const mine = await http()
        .get('/api/v1/couriers/me')
        .set('Authorization', `Bearer ${courierToken}`)
        .expect(200);
      expect(((mine.body as Envelope).data as Record<string, unknown>).employeeCode).toBe(
        'ORB-C-P40001',
      );

      const off = await http()
        .patch('/api/v1/couriers/me/availability')
        .set('Authorization', `Bearer ${courierToken}`)
        .send({ isAvailable: false })
        .expect(200);
      expect(((off.body as Envelope).data as Record<string, unknown>).isAvailable).toBe(false);

      await http()
        .patch('/api/v1/couriers/me/availability')
        .set('Authorization', `Bearer ${courierToken}`)
        .send({ isAvailable: true })
        .expect(200);
    });

    it('rejects a malformed availability body', async () => {
      await http()
        .patch('/api/v1/couriers/me/availability')
        .set('Authorization', `Bearer ${courierToken}`)
        .send({})
        .expect(400);
      await http()
        .patch('/api/v1/couriers/me/availability')
        .set('Authorization', `Bearer ${courierToken}`)
        .send({ isAvailable: 'yes' })
        .expect(400);
      await http()
        .patch('/api/v1/couriers/me/availability')
        .set('Authorization', `Bearer ${courierToken}`)
        .send({ isAvailable: true, extra: 1 })
        .expect(400);
    });

    it('exposes no COURIER-authorized route that mutates administrative fields', async () => {
      const forbidden = await http()
        .patch(`/api/v1/couriers/${courierId}`)
        .set('Authorization', `Bearer ${courierToken}`)
        .send({ vehicleType: 'TRUCK' })
        .expect(403);
      expect((forbidden.body as Envelope).error?.code).toBe('FORBIDDEN');
    });

    it('lets ADMIN list with filters and update courier fields', async () => {
      const list = await http()
        .get('/api/v1/couriers?isAvailable=true&vehicleType=VAN&sortBy=employeeCode&sortOrder=asc')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const body = list.body as ListEnvelope;
      expect(body.data.some((row) => row.employeeCode === 'ORB-C-P40001')).toBe(true);

      const updated = await http()
        .patch(`/api/v1/couriers/${courierId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleType: 'TRUCK' })
        .expect(200);
      const data = (updated.body as Envelope).data as Record<string, unknown>;
      expect(data.vehicleType).toBe('TRUCK');
      // Omitted fields are preserved.
      expect(data.employeeCode).toBe('ORB-C-P40001');

      await http()
        .patch(`/api/v1/couriers/${courierId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(400);
    });
  });

  describe('administrative user status', () => {
    it('deactivates a user, revokes sessions, and invalidates access tokens', async () => {
      const reg = await http()
        .post('/api/v1/auth/register')
        .send({
          email: 'p4.deactivate@example.com',
          password: 'Str0ng!pass',
          firstName: 'To',
          lastName: 'Deactivate',
          phone: '+15551110008',
        })
        .expect(201);
      const token = (reg.body as Envelope).data?.accessToken as string;
      const user = await prisma.user.findUniqueOrThrow({
        where: { email: 'p4.deactivate@example.com' },
      });

      const res = await http()
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200);
      expect(((res.body as Envelope).data as Record<string, unknown>).isActive).toBe(false);
      expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(
        0,
      );
      const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(after.tokenVersion).toBe(user.tokenVersion + 1);

      // The previously issued access token is now invalid.
      await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).expect(401);

      // Submitting the persisted value is a zero-write success.
      const idempotent = await http()
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200);
      expect(((idempotent.body as Envelope).data as Record<string, unknown>).isActive).toBe(false);
      const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(unchanged.tokenVersion).toBe(after.tokenVersion);

      // Reactivation preserves token version.
      const reactivated = await http()
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: true })
        .expect(200);
      expect(((reactivated.body as Envelope).data as Record<string, unknown>).isActive).toBe(true);
      const final = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(final.tokenVersion).toBe(after.tokenVersion);
    });

    it('validates the status body, id format, and absence', async () => {
      const user = await prisma.user.findUniqueOrThrow({
        where: { email: 'p4.deactivate@example.com' },
      });
      await http()
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: 'false' })
        .expect(400);
      await http()
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: true, extra: 1 })
        .expect(400);
      await http()
        .patch('/api/v1/admin/users/not-a-uuid/status')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: true })
        .expect(400);
      await http()
        .patch('/api/v1/admin/users/11111111-1111-4111-8111-111111111111/status')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(404);
    });

    it('denies the status endpoint to non-ADMIN roles', async () => {
      const user = await prisma.user.findUniqueOrThrow({
        where: { email: 'p4.deactivate@example.com' },
      });
      const res = await http()
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ isActive: false })
        .expect(403);
      expect((res.body as Envelope).error?.code).toBe('FORBIDDEN');
    });
  });
});
