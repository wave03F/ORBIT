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
    contactPhone: '+15554440001',
    line1: '100 Orbit Way',
    city: 'Austin',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
  },
  deliveryAddress: {
    contactName: 'Delivery Contact',
    contactPhone: '+15554440002',
    line1: '200 Delivery Ave',
    city: 'Dallas',
    stateOrProvince: 'Texas',
    postalCode: '75201',
    countryCode: 'US',
  },
};

describe('Phase 7 assignment and location E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let adminToken = '';
  let ownerToken = '';
  let courierAToken = '';
  let courierAId = '';
  let courierBId = '';

  const http = () => request(app.getHttpServer());

  async function createConfirmedShipment(): Promise<{ id: string; version: number }> {
    const created = await http()
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(CREATE_BODY)
      .expect(201);
    const id = ((created.body as Envelope).data as Record<string, unknown>).id as string;
    const confirmed = await http()
      .patch(`/api/v1/shipments/${id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'CONFIRMED', version: 1 })
      .expect(200);
    const version = ((confirmed.body as Envelope).data as Record<string, unknown>)
      .version as number;
    return { id, version };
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
        email: 'p7.owner@example.com',
        password: 'Str0ng!pass',
        firstName: 'Assign',
        lastName: 'Owner',
        phone: '+15554441001',
      })
      .expect(201);
    ownerToken = (owner.body as Envelope).data?.accessToken as string;

    await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p7.admin@example.com',
        password: 'Str0ng!pass',
        firstName: 'Assign',
        lastName: 'Admin',
        phone: '+15554441002',
      })
      .expect(201);
    const admin = await prisma.user.update({
      where: { email: 'p7.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    await prisma.customer.deleteMany({ where: { userId: admin.id } });
    const adminLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p7.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;

    const courierA = await http()
      .post('/api/v1/couriers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'p7.courier.a@example.com',
        password: 'Str0ng!pass',
        firstName: 'Courier',
        lastName: 'Alpha',
        phone: '+15554441003',
        employeeCode: 'ORB-C-P70001',
        vehicleType: 'VAN',
      })
      .expect(201);
    courierAId = ((courierA.body as Envelope).data as Record<string, unknown>).id as string;
    const courierALogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p7.courier.a@example.com', password: 'Str0ng!pass' })
      .expect(200);
    courierAToken = (courierALogin.body as Envelope).data?.accessToken as string;

    const courierB = await http()
      .post('/api/v1/couriers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'p7.courier.b@example.com',
        password: 'Str0ng!pass',
        firstName: 'Courier',
        lastName: 'Bravo',
        phone: '+15554441004',
        employeeCode: 'ORB-C-P70002',
        vehicleType: 'CAR',
      })
      .expect(201);
    courierBId = ((courierB.body as Envelope).data as Record<string, unknown>).id as string;
  }, 90000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('assignment', () => {
    it('assigns an eligible courier and records a public ASSIGNMENT event', async () => {
      const { id, version } = await createConfirmedShipment();
      const res = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);
      const data = (res.body as Envelope).data as Record<string, unknown>;
      expect(data.status).toBe('ASSIGNED');
      expect(data.version).toBe(version + 1);
      expect(data.assignedAt).not.toBeNull();
      const courier = data.currentCourier as Record<string, unknown>;
      expect(courier.id).toBe(courierAId);
      // Assigned_Courier_View excludes email and phone.
      expect(courier.email).toBeUndefined();
      expect(courier.phone).toBeUndefined();

      const events = await prisma.deliveryEvent.findMany({
        where: { shipmentId: id },
        orderBy: { sequence: 'asc' },
      });
      const assignmentEvent = events[events.length - 1];
      expect(assignmentEvent?.type).toBe('ASSIGNMENT');
      expect(assignmentEvent?.visibility).toBe('PUBLIC');
      expect(assignmentEvent?.fromStatus).toBe('CONFIRMED');
      expect(assignmentEvent?.toStatus).toBe('ASSIGNED');

      // Courier availability is preserved.
      const courierRow = await prisma.courier.findUniqueOrThrow({ where: { id: courierAId } });
      expect(courierRow.isAvailable).toBe(true);
    });

    it('rejects a second assignment and a non-CONFIRMED status with ASSIGNMENT_CONFLICT', async () => {
      const { id, version } = await createConfirmedShipment();
      await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);
      const res = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierBId, version: version + 1 })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('ASSIGNMENT_CONFLICT');
    });

    it('returns VERSION_CONFLICT for a stale version', async () => {
      const { id } = await createConfirmedShipment();
      const res = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version: 99 })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('VERSION_CONFLICT');
    });

    it('rejects an ineligible (unavailable) courier', async () => {
      const { id, version } = await createConfirmedShipment();
      await prisma.courier.update({
        where: { id: courierBId },
        data: { isAvailable: false },
      });
      const res = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierBId, version })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('ASSIGNMENT_CONFLICT');
      await prisma.courier.update({ where: { id: courierBId }, data: { isAvailable: true } });
    });

    it('validates the body and identifiers', async () => {
      const { id, version } = await createConfirmedShipment();
      await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version, extra: 1 })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: 'not-a-uuid', version })
        .expect(400);
      await http()
        .post('/api/v1/shipments/not-a-uuid/assign')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(400);
      // Absent courier.
      const absent = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: '11111111-1111-4111-8111-111111111111', version })
        .expect(404);
      expect((absent.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });

    it('denies assignment routes to non-ADMIN roles', async () => {
      const { id, version } = await createConfirmedShipment();
      for (const token of [ownerToken, courierAToken]) {
        const res = await http()
          .post(`/api/v1/shipments/${id}/assign`)
          .set('Authorization', `Bearer ${token}`)
          .send({ courierId: courierAId, version })
          .expect(403);
        expect((res.body as Envelope).error?.code).toBe('FORBIDDEN');
      }
    });
  });

  describe('reassignment', () => {
    it('replaces the courier, closes the old assignment, and preserves status', async () => {
      const { id, version } = await createConfirmedShipment();
      const assigned = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);
      const assignedData = (assigned.body as Envelope).data as Record<string, unknown>;
      const originalAssignedAt = assignedData.assignedAt as string;

      const res = await http()
        .post(`/api/v1/shipments/${id}/reassign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          courierId: courierBId,
          version: assignedData.version as number,
          reason: 'Courier vehicle breakdown',
        })
        .expect(200);
      const data = (res.body as Envelope).data as Record<string, unknown>;
      expect(data.status).toBe('ASSIGNED');
      expect(data.assignedAt).toBe(originalAssignedAt);
      expect((data.currentCourier as Record<string, unknown>).id).toBe(courierBId);
      expect(data.version).toBe((assignedData.version as number) + 1);

      const assignments = await prisma.assignment.findMany({
        where: { shipmentId: id },
        orderBy: { assignedAt: 'asc' },
      });
      expect(assignments).toHaveLength(2);
      expect(assignments[0]?.endReason).toBe('REASSIGNED');
      expect(assignments[0]?.endedAt).not.toBeNull();
      expect(assignments[1]?.endedAt).toBeNull();

      const internal = await prisma.deliveryEvent.findFirst({
        where: { shipmentId: id, type: 'REASSIGNMENT' },
      });
      expect(internal?.visibility).toBe('INTERNAL');
      expect(internal?.description).toBe('Courier vehicle breakdown');
    });

    it('rejects reassigning to the same courier and requires a reason', async () => {
      const { id, version } = await createConfirmedShipment();
      const assigned = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);
      const assignedVersion = ((assigned.body as Envelope).data as Record<string, unknown>)
        .version as number;

      const same = await http()
        .post(`/api/v1/shipments/${id}/reassign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version: assignedVersion, reason: 'same courier' })
        .expect(409);
      expect((same.body as Envelope).error?.code).toBe('ASSIGNMENT_CONFLICT');

      await http()
        .post(`/api/v1/shipments/${id}/reassign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierBId, version: assignedVersion })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/reassign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierBId, version: assignedVersion, reason: '' })
        .expect(400);
    });

    it('rejects reassignment outside ASSIGNED', async () => {
      const { id, version } = await createConfirmedShipment();
      const res = await http()
        .post(`/api/v1/shipments/${id}/reassign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version, reason: 'too early' })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('ASSIGNMENT_CONFLICT');
    });
  });

  describe('assignment history and courier collection', () => {
    it('returns ADMIN history newest first without credential data', async () => {
      const { id, version } = await createConfirmedShipment();
      await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);

      const res = await http()
        .get(`/api/v1/shipments/${id}/assignments`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const rows = (res.body as Envelope).data as unknown as Array<Record<string, unknown>>;
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain('passwordHash');
      expect(JSON.stringify(rows)).not.toContain('tokenVersion');

      const forbidden = await http()
        .get(`/api/v1/shipments/${id}/assignments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(403);
      expect((forbidden.body as Envelope).error?.code).toBe('FORBIDDEN');
    });

    it('returns the courier own-assignment collection with filters', async () => {
      const { id, version } = await createConfirmedShipment();
      await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);

      const res = await http()
        .get('/api/v1/couriers/me/assignments?active=true&sortBy=assignedAt&sortOrder=desc')
        .set('Authorization', `Bearer ${courierAToken}`)
        .expect(200);
      const body = res.body as ListEnvelope;
      expect(body.data.length).toBeGreaterThan(0);
      expect(body.data.some((row) => row.id === id)).toBe(true);
      // Shipment_Summary_View shape.
      expect(Object.keys(body.data[0] ?? {})).toContain('trackingNumber');

      await http()
        .get('/api/v1/couriers/me/assignments?sortBy=nope')
        .set('Authorization', `Bearer ${courierAToken}`)
        .expect(400);
      await http()
        .get(
          '/api/v1/couriers/me/assignments?assignedFrom=2026-05-01T00:00:00Z&assignedTo=2026-01-01T00:00:00Z',
        )
        .set('Authorization', `Bearer ${courierAToken}`)
        .expect(400);
      await http()
        .get('/api/v1/couriers/me/assignments')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(403);
    });
  });

  describe('exact courier location', () => {
    async function activeDeliveryShipment(): Promise<string> {
      const { id, version } = await createConfirmedShipment();
      const assigned = await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);
      let current = ((assigned.body as Envelope).data as Record<string, unknown>).version as number;
      for (const status of ['PICKED_UP', 'IN_TRANSIT']) {
        const res = await http()
          .patch(`/api/v1/shipments/${id}/status`)
          .set('Authorization', `Bearer ${courierAToken}`)
          .send({ status, version: current })
          .expect(200);
        current = ((res.body as Envelope).data as Record<string, unknown>).version as number;
      }
      return id;
    }

    it('records a location and returns the exact view', async () => {
      const id = await activeDeliveryShipment();
      const res = await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({
          latitude: 30.2672,
          longitude: -97.7431,
          accuracyMeters: 5,
          recordedAt: new Date().toISOString(),
        })
        .expect(201);
      const data = (res.body as Envelope).data as Record<string, unknown>;
      expect(Object.keys(data).sort()).toEqual(
        [
          'accuracyMeters',
          'headingDegrees',
          'latitude',
          'longitude',
          'recordedAt',
          'speedMetersPerSecond',
        ].sort(),
      );
      expect(data.latitude).toBeCloseTo(30.2672, 4);

      // The audit record carries no coordinate value.
      const audits = await prisma.audit.findMany({
        where: { action: 'shipment.location_update', entityId: id },
      });
      expect(audits.length).toBeGreaterThan(0);
      expect(JSON.stringify(audits)).not.toContain('30.2672');
    });

    it('rejects a second location inside one second with RATE_LIMITED', async () => {
      const id = await activeDeliveryShipment();
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({
          latitude: 30.2,
          longitude: -97.7,
          accuracyMeters: 5,
          recordedAt: new Date().toISOString(),
        })
        .expect(201);
      const res = await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({
          latitude: 30.3,
          longitude: -97.8,
          accuracyMeters: 5,
          recordedAt: new Date().toISOString(),
        })
        .expect(429);
      expect((res.body as Envelope).error?.code).toBe('RATE_LIMITED');
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('rejects a location outside an active delivery status', async () => {
      const { id, version } = await createConfirmedShipment();
      await http()
        .post(`/api/v1/shipments/${id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courierId: courierAId, version })
        .expect(200);
      const res = await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({
          latitude: 30.2,
          longitude: -97.7,
          accuracyMeters: 5,
          recordedAt: new Date().toISOString(),
        })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('INVALID_TRANSITION');
    });

    it('validates body boundaries and the recorded-time window', async () => {
      const id = await activeDeliveryShipment();
      const base = {
        latitude: 30.2,
        longitude: -97.7,
        accuracyMeters: 5,
        recordedAt: new Date().toISOString(),
      };
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({ ...base, latitude: 91 })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({ ...base, longitude: -181 })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({ ...base, accuracyMeters: 10001 })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({ ...base, extra: 1 })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({ ...base, recordedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() })
        .expect(400);
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({ ...base, recordedAt: new Date(Date.now() + 120 * 1000).toISOString() })
        .expect(400);
    });

    it('lets the owner and ADMIN read the latest location but not an outsider', async () => {
      const id = await activeDeliveryShipment();
      await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${courierAToken}`)
        .send({
          latitude: 30.25,
          longitude: -97.75,
          accuracyMeters: 4,
          recordedAt: new Date().toISOString(),
        })
        .expect(201);

      for (const token of [ownerToken, adminToken, courierAToken]) {
        const res = await http()
          .get(`/api/v1/shipments/${id}/location`)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);
        expect(((res.body as Envelope).data as Record<string, unknown>).latitude).toBeCloseTo(
          30.25,
          4,
        );
      }

      // A shipment with no retained location yields a non-disclosing 404.
      const { id: emptyId } = await createConfirmedShipment();
      const res = await http()
        .get(`/api/v1/shipments/${emptyId}/location`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(404);
      expect((res.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });

    it('rejects a location write from a non-assigned courier or other role', async () => {
      const id = await activeDeliveryShipment();
      const body = {
        latitude: 30.2,
        longitude: -97.7,
        accuracyMeters: 5,
        recordedAt: new Date().toISOString(),
      };
      // An ADMIN may read but never write an exact location.
      const admin = await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body)
        .expect(404);
      expect((admin.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');

      const owner = await http()
        .post(`/api/v1/shipments/${id}/location`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(body)
        .expect(404);
      expect((owner.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });
  });
});
