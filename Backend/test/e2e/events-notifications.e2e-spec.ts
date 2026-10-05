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

const CREATE_BODY = {
  serviceLevel: 'EXPRESS',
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
    contactName: 'Pickup Contact',
    contactPhone: '+15553330001',
    line1: '100 Orbit Way',
    city: 'Austin',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
  },
  deliveryAddress: {
    contactName: 'Delivery Contact',
    contactPhone: '+15553330002',
    line1: '200 Delivery Ave',
    city: 'Dallas',
    stateOrProvince: 'Texas',
    postalCode: '75201',
    countryCode: 'US',
  },
};

describe('Phase 6 events and notifications E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let adminToken = '';
  let ownerToken = '';
  let courierToken = '';
  let courierId = '';
  let adminUserId = '';

  const http = () => request(app.getHttpServer());

  async function createShipment(): Promise<string> {
    const res = await http()
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(CREATE_BODY)
      .expect(201);
    return ((res.body as Envelope).data as Record<string, unknown>).id as string;
  }

  /** Put a shipment into IN_TRANSIT with the courier on an active assignment. */
  async function assignAndAdvance(shipmentId: string): Promise<void> {
    await http()
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'CONFIRMED', version: 1 })
      .expect(200);
    await prisma.assignment.create({
      data: {
        shipmentId,
        courierId,
        assignedByUserId: adminUserId,
        assignedAt: new Date(),
      },
    });
    await prisma.shipment.update({
      where: { id: shipmentId },
      data: { status: 'IN_TRANSIT', currentCourierId: courierId, assignedAt: new Date() },
    });
  }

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

    const owner = await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p6.owner@example.com',
        password: 'Str0ng!pass',
        firstName: 'Event',
        lastName: 'Owner',
        phone: '+15553331001',
      })
      .expect(201);
    ownerToken = (owner.body as Envelope).data?.accessToken as string;

    await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p6.admin@example.com',
        password: 'Str0ng!pass',
        firstName: 'Event',
        lastName: 'Admin',
        phone: '+15553331002',
      })
      .expect(201);
    const admin = await prisma.user.update({
      where: { email: 'p6.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    adminUserId = admin.id;
    await prisma.customer.deleteMany({ where: { userId: admin.id } });
    const adminLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p6.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;

    const courier = await http()
      .post('/api/v1/couriers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'p6.courier@example.com',
        password: 'Str0ng!pass',
        firstName: 'Event',
        lastName: 'Courier',
        phone: '+15553331003',
        employeeCode: 'ORB-C-P60001',
        vehicleType: 'VAN',
      })
      .expect(201);
    courierId = ((courier.body as Envelope).data as Record<string, unknown>).id as string;
    const courierLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p6.courier@example.com', password: 'Str0ng!pass' })
      .expect(200);
    courierToken = (courierLogin.body as Envelope).data?.accessToken as string;
  }, 60000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('manual events', () => {
    it('lets the active courier append a NOTE with the next sequence and no notification', async () => {
      const shipmentId = await createShipment();
      await assignAndAdvance(shipmentId);

      const before = await prisma.notification.count({ where: { shipmentId } });
      const res = await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${courierToken}`)
        .send({ type: 'NOTE', description: 'Left with reception', visibility: 'INTERNAL' })
        .expect(201);
      const data = (res.body as Envelope).data as Record<string, unknown>;
      expect(data.type).toBe('NOTE');
      expect(data.visibility).toBe('INTERNAL');
      // Sequence 1 is creation and sequence 2 is the CONFIRMED status event.
      expect(data.sequence).toBe(3);
      expect(await prisma.notification.count({ where: { shipmentId } })).toBe(before);
    });

    it('creates DELIVERY_EXCEPTION notifications for owner and admins on EXCEPTION', async () => {
      const shipmentId = await createShipment();
      await assignAndAdvance(shipmentId);

      await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'EXCEPTION', description: 'Vehicle breakdown', visibility: 'PUBLIC' })
        .expect(201);

      const exceptions = await prisma.notification.findMany({
        where: { shipmentId, type: 'DELIVERY_EXCEPTION' },
      });
      expect(exceptions.length).toBeGreaterThanOrEqual(2);
      expect(exceptions.some((n) => n.userId === adminUserId)).toBe(true);
    });

    it('denies a CUSTOMER with 403', async () => {
      const shipmentId = await createShipment();
      const res = await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ type: 'NOTE', description: 'mine', visibility: 'PUBLIC' })
        .expect(403);
      expect((res.body as Envelope).error?.code).toBe('FORBIDDEN');
    });

    it('rejects a type outside NOTE or EXCEPTION and unknown fields', async () => {
      const shipmentId = await createShipment();
      await assignAndAdvance(shipmentId);
      await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'STATUS_CHANGED', description: 'x', visibility: 'PUBLIC' })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'NOTE', description: 'x', visibility: 'SECRET' })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'NOTE', description: 'x', visibility: 'PUBLIC', sequence: 9 })
        .expect(400);
    });

    it('rejects an occurrence time outside the accepted window', async () => {
      const shipmentId = await createShipment();
      await assignAndAdvance(shipmentId);
      const tooEarly = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
      const tooLate = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'NOTE',
          description: 'late',
          visibility: 'PUBLIC',
          occurredAt: tooEarly,
        })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'NOTE', description: 'early', visibility: 'PUBLIC', occurredAt: tooLate })
        .expect(400);
    });

    it('rejects a manual event on a terminal shipment with INVALID_TRANSITION', async () => {
      const shipmentId = await createShipment();
      await http()
        .patch(`/api/v1/shipments/${shipmentId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CANCELLED', version: 1, reasonCode: 'DUPLICATE' })
        .expect(200);
      const res = await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'NOTE', description: 'after the fact', visibility: 'PUBLIC' })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('INVALID_TRANSITION');
    });

    it('scopes the collection by visibility and supports filters and sorts', async () => {
      const shipmentId = await createShipment();
      await assignAndAdvance(shipmentId);
      await http()
        .post(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'NOTE', description: 'internal only', visibility: 'INTERNAL' })
        .expect(201);

      // The owner sees only PUBLIC events.
      const ownerList = await http()
        .get(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const ownerRows = (ownerList.body as ListEnvelope).data;
      expect(ownerRows.every((row) => row.visibility === 'PUBLIC')).toBe(true);

      // An admin sees PUBLIC and INTERNAL.
      const adminList = await http()
        .get(`/api/v1/shipments/${shipmentId}/events?sortBy=sequence&sortOrder=asc`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const adminRows = (adminList.body as ListEnvelope).data;
      expect(adminRows.some((row) => row.visibility === 'INTERNAL')).toBe(true);
      expect(adminRows[0]?.sequence).toBe(1);

      // Type filter.
      const filtered = await http()
        .get(`/api/v1/shipments/${shipmentId}/events?type=NOTE`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect((filtered.body as ListEnvelope).data.every((row) => row.type === 'NOTE')).toBe(true);

      // Unsupported sort and reversed range.
      await http()
        .get(`/api/v1/shipments/${shipmentId}/events?sortBy=nope`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get(
          `/api/v1/shipments/${shipmentId}/events?occurredFrom=2026-05-01T00:00:00Z&occurredTo=2026-01-01T00:00:00Z`,
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('returns a non-disclosing 404 for an out-of-scope shipment', async () => {
      const shipmentId = await createShipment();
      const res = await http()
        .get(`/api/v1/shipments/${shipmentId}/events`)
        .set('Authorization', `Bearer ${courierToken}`)
        .expect(404);
      expect((res.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });
  });

  describe('notification reads', () => {
    it('lists only the authenticated user notifications with exact view keys', async () => {
      const res = await http()
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const body = res.body as ListEnvelope;
      expect(body.data.length).toBeGreaterThan(0);
      expect(Object.keys(body.data[0] ?? {}).sort()).toEqual(
        ['body', 'createdAt', 'id', 'readAt', 'shipmentId', 'title', 'type'].sort(),
      );
      expect(body.meta.pagination.total).toBeGreaterThan(0);
    });

    it('returns an unread count and supports the unread filter', async () => {
      const count = await http()
        .get('/api/v1/notifications/unread-count')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const value = ((count.body as Envelope).data as Record<string, unknown>).count as number;
      expect(value).toBeGreaterThan(0);

      const unread = await http()
        .get('/api/v1/notifications?unread=true')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect((unread.body as ListEnvelope).data.every((row) => row.readAt === null)).toBe(true);
    });

    it('marks one notification read idempotently', async () => {
      const list = await http()
        .get('/api/v1/notifications?unread=true')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const first = (list.body as ListEnvelope).data[0] as Record<string, unknown>;
      const id = first.id as string;

      const read = await http()
        .patch(`/api/v1/notifications/${id}/read`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const readAt = ((read.body as Envelope).data as Record<string, unknown>).readAt as string;
      expect(readAt).not.toBeNull();

      // A repeat preserves the original timestamp.
      const again = await http()
        .patch(`/api/v1/notifications/${id}/read`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(((again.body as Envelope).data as Record<string, unknown>).readAt).toBe(readAt);
    });

    it('returns 400 for a malformed id and 404 for another user notification', async () => {
      await http()
        .patch('/api/v1/notifications/not-a-uuid/read')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(400);

      const ownerNotification = await prisma.notification.findFirstOrThrow({
        where: { user: { email: 'p6.owner@example.com' } },
      });
      const res = await http()
        .patch(`/api/v1/notifications/${ownerNotification.id}/read`)
        .set('Authorization', `Bearer ${courierToken}`)
        .expect(404);
      expect((res.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });

    it('marks all remaining notifications read and then reports zero', async () => {
      const first = await http()
        .patch('/api/v1/notifications/read-all')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const updated = ((first.body as Envelope).data as Record<string, unknown>)
        .updatedCount as number;
      expect(updated).toBeGreaterThanOrEqual(1);

      const second = await http()
        .patch('/api/v1/notifications/read-all')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(((second.body as Envelope).data as Record<string, unknown>).updatedCount).toBe(0);

      const count = await http()
        .get('/api/v1/notifications/unread-count')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(((count.body as Envelope).data as Record<string, unknown>).count).toBe(0);
    });

    it('rejects an unsupported sort value and a reversed created range', async () => {
      await http()
        .get('/api/v1/notifications?sortBy=nope')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(400);
      await http()
        .get(
          '/api/v1/notifications?createdFrom=2026-05-01T00:00:00Z&createdTo=2026-01-01T00:00:00Z',
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(400);
    });

    it('requires authentication for every notification route', async () => {
      await http().get('/api/v1/notifications').expect(401);
      await http().get('/api/v1/notifications/unread-count').expect(401);
      await http().patch('/api/v1/notifications/read-all').expect(401);
    });
  });
});
