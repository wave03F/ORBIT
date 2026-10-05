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
}

interface ListEnvelope {
  data: Array<Record<string, unknown>>;
  meta: { pagination: Record<string, unknown> };
}

describe('Phase 9 administration and analytics E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let adminToken = '';
  let customerToken = '';
  let adminUserId = '';
  let customerUserId = '';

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

    const customer = await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p9.customer@example.com',
        password: 'Str0ng!pass',
        firstName: 'Admin',
        lastName: 'Customer',
        phone: '+15557771001',
      })
      .expect(201);
    customerToken = (customer.body as Envelope).data?.accessToken as string;
    customerUserId = ((customer.body as Envelope).data?.user as Record<string, unknown>)
      .id as string;

    await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p9.admin@example.com',
        password: 'Str0ng!pass',
        firstName: 'Phase9',
        lastName: 'Admin',
        phone: '+15557771002',
      })
      .expect(201);
    const admin = await prisma.user.update({
      where: { email: 'p9.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    adminUserId = admin.id;
    await prisma.customer.deleteMany({ where: { userId: admin.id } });
    const adminLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p9.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;
  }, 90000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('administrative user reads', () => {
    it('lists users with exact User_View keys and filters', async () => {
      const res = await http()
        .get('/api/v1/admin/users?role=CUSTOMER&isActive=true&sortBy=email&sortOrder=asc')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const body = res.body as ListEnvelope;
      expect(body.data.length).toBeGreaterThan(0);
      expect(Object.keys(body.data[0] ?? {}).sort()).toEqual(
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
      expect(body.data.every((row) => row.role === 'CUSTOMER')).toBe(true);
    });

    it('supports search and rejects invalid query values', async () => {
      const found = await http()
        .get('/api/v1/admin/users?search=p9.admin')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect((found.body as ListEnvelope).data.length).toBeGreaterThan(0);

      await http()
        .get('/api/v1/admin/users?sortBy=nope')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/admin/users?role=WIZARD')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/admin/users?createdFrom=2026-05-01T00:00:00Z&createdTo=2026-01-01T00:00:00Z')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/admin/users?limit=101')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('returns user detail with the related profile', async () => {
      const res = await http()
        .get(`/api/v1/admin/users/${customerUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const data = (res.body as Envelope).data as Record<string, unknown>;
      expect((data.user as Record<string, unknown>).email).toBe('p9.customer@example.com');
      expect(data.customer).not.toBeNull();
      expect(data.courier).toBeNull();
      expect(JSON.stringify(data)).not.toContain('tokenVersion');
    });

    it('returns 400 for a malformed id and 404 for an absent user', async () => {
      await http()
        .get('/api/v1/admin/users/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      const absent = await http()
        .get('/api/v1/admin/users/11111111-1111-4111-8111-111111111111')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
      expect((absent.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });

    it('denies every admin route to a non-ADMIN role', async () => {
      for (const path of [
        '/api/v1/admin/users',
        `/api/v1/admin/users/${customerUserId}`,
        '/api/v1/admin/audit-logs',
        '/api/v1/admin/analytics/overview',
        '/api/v1/admin/analytics/shipments',
        '/api/v1/admin/analytics/couriers',
      ]) {
        const res = await http()
          .get(path)
          .set('Authorization', `Bearer ${customerToken}`)
          .expect(403);
        expect((res.body as Envelope).error?.code).toBe('FORBIDDEN');
      }
    });
  });

  describe('audit-log collection', () => {
    it('returns sanitized audit items without ipAddress or userAgent', async () => {
      const res = await http()
        .get('/api/v1/admin/audit-logs?sortBy=createdAt&sortOrder=desc')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const body = res.body as ListEnvelope;
      expect(body.data.length).toBeGreaterThan(0);
      expect(Object.keys(body.data[0] ?? {}).sort()).toEqual(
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
      const serialized = JSON.stringify(body.data);
      expect(serialized).not.toContain('ipAddress');
      expect(serialized).not.toContain('userAgent');
      expect(serialized).not.toContain('passwordHash');
    });

    it('filters by action, entityType, and actor', async () => {
      const res = await http()
        .get('/api/v1/admin/audit-logs?action=auth.register&entityType=User')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const rows = (res.body as ListEnvelope).data;
      expect(rows.every((row) => row.action === 'auth.register')).toBe(true);

      await http()
        .get('/api/v1/admin/audit-logs?actorUserId=not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/admin/audit-logs?sortBy=nope')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });
  });

  describe('analytics', () => {
    it('returns overview counts as non-negative integers', async () => {
      const res = await http()
        .get('/api/v1/admin/analytics/overview')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const data = (res.body as Envelope).data as Record<string, number>;
      for (const value of Object.values(data)) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
      expect(data.activeCustomers).toBeGreaterThanOrEqual(1);
    });

    it('returns ascending shipment buckets for each supported bucket value', async () => {
      for (const bucket of ['day', 'week', 'month']) {
        const res = await http()
          .get(
            `/api/v1/admin/analytics/shipments?bucket=${bucket}&from=2026-06-01T00:00:00Z&to=2026-06-20T00:00:00Z`,
          )
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);
        const rows = (res.body as Envelope).data as unknown as Array<Record<string, unknown>>;
        expect(rows.length).toBeGreaterThan(0);
        const starts = rows.map((row) => new Date(row.bucketStart as string).getTime());
        expect([...starts].sort((a, b) => a - b)).toEqual(starts);
      }
    });

    it('accepts an IANA timezone and rejects an unknown one', async () => {
      await http()
        .get('/api/v1/admin/analytics/shipments?timezone=Asia/Bangkok')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      await http()
        .get('/api/v1/admin/analytics/shipments?timezone=Mars/Olympus')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('rejects an unsupported bucket, reversed interval, and oversized interval', async () => {
      await http()
        .get('/api/v1/admin/analytics/shipments?bucket=hour')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/admin/analytics/overview?from=2026-06-01T00:00:00Z&to=2026-05-01T00:00:00Z')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/admin/analytics/overview?from=2020-01-01T00:00:00Z&to=2026-01-01T00:00:00Z')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/admin/analytics/overview?from=not-a-date')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      // An unknown query field is outside the DTO allowlist.
      await http()
        .get('/api/v1/admin/analytics/overview?unknown=1')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('returns courier metrics with exact keys and no customer data', async () => {
      await http()
        .post('/api/v1/couriers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'p9.courier@example.com',
          password: 'Str0ng!pass',
          firstName: 'Phase9',
          lastName: 'Courier',
          phone: '+15557771003',
          employeeCode: 'ORB-C-P90001',
          vehicleType: 'VAN',
        })
        .expect(201);

      const res = await http()
        .get('/api/v1/admin/analytics/couriers')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const rows = (res.body as Envelope).data as unknown as Array<Record<string, unknown>>;
      expect(rows.length).toBeGreaterThan(0);
      expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
        [
          'activeCount',
          'assignedCount',
          'averageDeliveryMinutes',
          'deliveredCount',
          'deliveryFailedCount',
          'employeeCode',
          'firstName',
          'id',
          'lastName',
        ].sort(),
      );
      // No courier has delivered yet, so the average is null.
      expect(rows[0]?.averageDeliveryMinutes).toBeNull();
      expect(JSON.stringify(rows)).not.toContain('@example.com');
    });
  });

  describe('last-active-ADMIN invariant', () => {
    it('denies deactivating the only active ADMIN and preserves state', async () => {
      const before = await prisma.user.findUniqueOrThrow({ where: { id: adminUserId } });
      const res = await http()
        .patch(`/api/v1/admin/users/${adminUserId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('ASSIGNMENT_CONFLICT');

      const after = await prisma.user.findUniqueOrThrow({ where: { id: adminUserId } });
      expect(after.isActive).toBe(true);
      expect(after.tokenVersion).toBe(before.tokenVersion);

      // A sanitized denial audit record exists.
      const denial = await prisma.audit.findFirst({
        where: { action: 'admin.user_deactivate_denied', entityId: adminUserId },
      });
      expect(denial).not.toBeNull();
    });

    it('allows deactivating one ADMIN while another remains active', async () => {
      await http()
        .post('/api/v1/auth/register')
        .send({
          email: 'p9.admin2@example.com',
          password: 'Str0ng!pass',
          firstName: 'Second',
          lastName: 'Admin',
          phone: '+15557771004',
        })
        .expect(201);
      const second = await prisma.user.update({
        where: { email: 'p9.admin2@example.com' },
        data: { role: 'ADMIN' },
      });
      await prisma.customer.deleteMany({ where: { userId: second.id } });

      const res = await http()
        .patch(`/api/v1/admin/users/${second.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200);
      expect(((res.body as Envelope).data as Record<string, unknown>).isActive).toBe(false);

      // The first ADMIN is now the only active one and cannot be deactivated.
      await http()
        .patch(`/api/v1/admin/users/${adminUserId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(409);
    });
  });
});
