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

const PICKUP = {
  contactName: 'Pickup Contact',
  contactPhone: '+15552220001',
  line1: '100 Orbit Way',
  city: 'Austin',
  stateOrProvince: 'Texas',
  postalCode: '78701',
  countryCode: 'US',
};

const DELIVERY = {
  contactName: 'Delivery Contact',
  contactPhone: '+15552220002',
  line1: '200 Delivery Ave',
  city: 'Dallas',
  stateOrProvince: 'Texas',
  postalCode: '75201',
  countryCode: 'US',
};

const PACKAGE = {
  description: 'Demo parcel',
  weightGrams: 1500,
  lengthMm: 300,
  widthMm: 200,
  heightMm: 150,
  declaredValueCents: 2500,
  currency: 'USD',
};

const CREATE_BODY = {
  serviceLevel: 'EXPRESS',
  package: PACKAGE,
  pickupAddress: PICKUP,
  deliveryAddress: DELIVERY,
};

describe('Phase 5 shipments and lifecycle E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let adminToken = '';
  let ownerToken = '';
  let otherCustomerToken = '';
  let courierToken = '';
  let courierId = '';

  const http = () => request(app.getHttpServer());

  async function registerCustomer(email: string, phone: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'Str0ng!pass',
        firstName: 'Ship',
        lastName: 'Customer',
        phone,
      })
      .expect(201);
    return (res.body as Envelope).data?.accessToken as string;
  }

  async function createShipment(token: string): Promise<Record<string, unknown>> {
    const res = await http()
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${token}`)
      .send(CREATE_BODY)
      .expect(201);
    return (res.body as Envelope).data as Record<string, unknown>;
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

    ownerToken = await registerCustomer('p5.owner@example.com', '+15552221001');
    otherCustomerToken = await registerCustomer('p5.other@example.com', '+15552221002');

    await registerCustomer('p5.admin@example.com', '+15552221003');
    await prisma.user.update({
      where: { email: 'p5.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    await prisma.customer.deleteMany({ where: { user: { email: 'p5.admin@example.com' } } });
    const adminLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p5.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;

    const courier = await http()
      .post('/api/v1/couriers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'p5.courier@example.com',
        password: 'Str0ng!pass',
        firstName: 'Ship',
        lastName: 'Courier',
        phone: '+15552221004',
        employeeCode: 'ORB-C-P50001',
        vehicleType: 'VAN',
      })
      .expect(201);
    courierId = ((courier.body as Envelope).data as Record<string, unknown>).id as string;
    const courierLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p5.courier@example.com', password: 'Str0ng!pass' })
      .expect(200);
    courierToken = (courierLogin.body as Envelope).data?.accessToken as string;
  }, 120000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('creation', () => {
    it('creates a shipment with status CREATED, version 1, and a sequence-1 event', async () => {
      const data = await createShipment(ownerToken);
      expect(data.status).toBe('CREATED');
      expect(data.version).toBe(1);
      expect(data.currentCourier).toBeNull();
      expect(data.trackingNumber).toMatch(/^ORB-[A-Z0-9]{12}$/);
      expect(data.confirmedAt).toBeNull();

      const shipmentId = data.id as string;
      const events = await prisma.deliveryEvent.findMany({ where: { shipmentId } });
      expect(events).toHaveLength(1);
      expect(events[0]?.sequence).toBe(1);
      expect(events[0]?.toStatus).toBe('CREATED');
      expect(events[0]?.visibility).toBe('PUBLIC');

      // Creation makes no assignment, location, or notification rows.
      expect(await prisma.assignment.count({ where: { shipmentId } })).toBe(0);
      expect(await prisma.courierLocation.count({ where: { shipmentId } })).toBe(0);
      expect(await prisma.notification.count({ where: { shipmentId } })).toBe(0);
      expect(await prisma.audit.count({ where: { entityId: shipmentId } })).toBe(1);
      expect(await prisma.address.count({ where: { shipmentId } })).toBe(2);
    });

    it('rejects server-controlled and unknown fields', async () => {
      for (const extra of [
        { status: 'DELIVERED' },
        { trackingNumber: 'ORB-AAAAAAAAAAAA' },
        { customerId: '11111111-1111-4111-8111-111111111111' },
        { version: 3 },
        { confirmedAt: '2026-01-01T00:00:00Z' },
      ]) {
        await http()
          .post('/api/v1/shipments')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ ...CREATE_BODY, ...extra })
          .expect(400);
      }
    });

    it('rejects identical pickup and delivery addresses after normalization', async () => {
      const res = await http()
        .post('/api/v1/shipments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          ...CREATE_BODY,
          deliveryAddress: {
            ...PICKUP,
            contactName: 'Someone Else',
            line1: '  100   ORBIT   way ',
            city: 'AUSTIN',
          },
        })
        .expect(400);
      expect((res.body as Envelope).error?.code).toBe('VALIDATION_ERROR');
    });

    it('rejects package and address boundary violations', async () => {
      await http()
        .post('/api/v1/shipments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...CREATE_BODY, package: { ...PACKAGE, weightGrams: 0 } })
        .expect(400);
      await http()
        .post('/api/v1/shipments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...CREATE_BODY, package: { ...PACKAGE, weightGrams: 100001 } })
        .expect(400);
      await http()
        .post('/api/v1/shipments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...CREATE_BODY, pickupAddress: { ...PICKUP, countryCode: 'USA' } })
        .expect(400);
      await http()
        .post('/api/v1/shipments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...CREATE_BODY, serviceLevel: 'OVERNIGHT' })
        .expect(400);
    });

    it('denies creation to COURIER and ADMIN', async () => {
      await http()
        .post('/api/v1/shipments')
        .set('Authorization', `Bearer ${courierToken}`)
        .send(CREATE_BODY)
        .expect(403);
      await http()
        .post('/api/v1/shipments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(CREATE_BODY)
        .expect(403);
    });
  });

  describe('reads and scope', () => {
    it('scopes the collection to the owner and allows ADMIN to see all', async () => {
      const mine = await http()
        .get('/api/v1/shipments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const mineBody = mine.body as ListEnvelope;
      expect(mineBody.data.length).toBeGreaterThan(0);

      const others = await http()
        .get('/api/v1/shipments')
        .set('Authorization', `Bearer ${otherCustomerToken}`)
        .expect(200);
      expect((others.body as ListEnvelope).data).toHaveLength(0);

      const admin = await http()
        .get('/api/v1/shipments')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect((admin.body as ListEnvelope).data.length).toBeGreaterThanOrEqual(mineBody.data.length);
    });

    it('returns a non-disclosing 404 for another customer shipment', async () => {
      const data = await createShipment(ownerToken);
      const res = await http()
        .get(`/api/v1/shipments/${data.id as string}`)
        .set('Authorization', `Bearer ${otherCustomerToken}`)
        .expect(404);
      expect((res.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
      expect(JSON.stringify(res.body)).not.toContain('ORB-');
    });

    it('rejects a malformed shipment id and non-ADMIN identity filters', async () => {
      await http()
        .get('/api/v1/shipments/not-a-uuid')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(400);
      await http()
        .get('/api/v1/shipments?customerId=11111111-1111-4111-8111-111111111111')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(400);
      await http()
        .get('/api/v1/shipments?createdFrom=2026-05-01T00:00:00Z&createdTo=2026-01-01T00:00:00Z')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await http()
        .get('/api/v1/shipments?sortBy=nope')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('returns the timeline ordered by sequence with owner public visibility', async () => {
      const data = await createShipment(ownerToken);
      const res = await http()
        .get(`/api/v1/shipments/${data.id as string}/tracking`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      const body = (res.body as Envelope).data as {
        shipment: Record<string, unknown>;
        events: Array<Record<string, unknown>>;
      };
      expect(body.shipment.trackingNumber).toBe(data.trackingNumber);
      expect(body.events).toHaveLength(1);
      expect(body.events[0]?.sequence).toBe(1);
    });
  });

  describe('versioned patch', () => {
    it('replaces supplied values and increments version exactly once', async () => {
      const created = await createShipment(ownerToken);
      const res = await http()
        .patch(`/api/v1/shipments/${created.id as string}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ version: 1, serviceLevel: 'STANDARD' })
        .expect(200);
      const data = (res.body as Envelope).data as Record<string, unknown>;
      expect(data.serviceLevel).toBe('STANDARD');
      expect(data.version).toBe(2);
      // Omitted package fields are preserved.
      expect((data.package as Record<string, unknown>).description).toBe('Demo parcel');
    });

    it('returns VERSION_CONFLICT for a stale version', async () => {
      const created = await createShipment(ownerToken);
      const res = await http()
        .patch(`/api/v1/shipments/${created.id as string}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ version: 99, serviceLevel: 'STANDARD' })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('VERSION_CONFLICT');
    });

    it('rejects an update with no changed field', async () => {
      const created = await createShipment(ownerToken);
      await http()
        .patch(`/api/v1/shipments/${created.id as string}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ version: 1 })
        .expect(400);
    });

    it('blocks a customer patch once the shipment leaves CREATED', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);
      const res = await http()
        .patch(`/api/v1/shipments/${id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ version: 2, serviceLevel: 'STANDARD' })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('INVALID_TRANSITION');

      // ADMIN may still patch a CONFIRMED shipment.
      await http()
        .patch(`/api/v1/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: 2, serviceLevel: 'SAME_DAY' })
        .expect(200);
    });
  });

  describe('lifecycle transitions', () => {
    it('confirms, cancels with a reason, and records contiguous events', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;

      const confirmed = await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);
      const confirmedData = (confirmed.body as Envelope).data as Record<string, unknown>;
      expect(confirmedData.status).toBe('CONFIRMED');
      expect(confirmedData.version).toBe(2);
      expect(confirmedData.confirmedAt).not.toBeNull();

      const cancelled = await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CANCELLED', version: 2, reasonCode: 'CUSTOMER_REQUEST' })
        .expect(200);
      expect(((cancelled.body as Envelope).data as Record<string, unknown>).status).toBe(
        'CANCELLED',
      );

      const events = await prisma.deliveryEvent.findMany({
        where: { shipmentId: id },
        orderBy: { sequence: 'asc' },
      });
      expect(events.map((e) => e.sequence)).toEqual([1, 2, 3]);
      expect(events[2]?.reasonCode).toBe('CUSTOMER_REQUEST');

      // Owner and no courier: exactly one notification per status event.
      expect(await prisma.notification.count({ where: { shipmentId: id } })).toBe(2);
    });

    it('rejects an outbound transition from a terminal status', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CANCELLED', version: 1, reasonCode: 'DUPLICATE' })
        .expect(200);
      const res = await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 2 })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('INVALID_TRANSITION');
    });

    it('rejects ASSIGNED as a status-route target', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);
      const res = await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'ASSIGNED', version: 2 })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('INVALID_TRANSITION');
    });

    it('enforces conditional reason, note, and deliveredTo rules', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;
      // Cancel requires a reason.
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CANCELLED', version: 1 })
        .expect(400);
      // A reason outside the target enumeration.
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CANCELLED', version: 1, reasonCode: 'DAMAGED' })
        .expect(400);
      // OTHER requires a note.
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CANCELLED', version: 1, reasonCode: 'OTHER' })
        .expect(400);
      // deliveredTo is not applicable to CONFIRMED.
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1, deliveredTo: 'Someone' })
        .expect(400);
    });

    it('evaluates version before the transition policy', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;
      // Stale version with an also-invalid transition yields VERSION_CONFLICT.
      const res = await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'DELIVERED', version: 77, deliveredTo: 'X' })
        .expect(409);
      expect((res.body as Envelope).error?.code).toBe('VERSION_CONFLICT');
    });

    it('returns a non-disclosing 404 when the actor is outside mutation scope', async () => {
      const created = await createShipment(ownerToken);
      const res = await http()
        .patch(`/api/v1/shipments/${created.id as string}/status`)
        .set('Authorization', `Bearer ${otherCustomerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(404);
      expect((res.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });

    it('runs the full delivery path and closes the assignment on DELIVERED', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);

      // Seed an active assignment directly; the assign route arrives in Phase 7.
      const adminUser = await prisma.user.findUniqueOrThrow({
        where: { email: 'p5.admin@example.com' },
      });
      await prisma.assignment.create({
        data: {
          shipmentId: id,
          courierId,
          assignedByUserId: adminUser.id,
          assignedAt: new Date(),
        },
      });
      await prisma.shipment.update({
        where: { id },
        data: { status: 'ASSIGNED', currentCourierId: courierId, assignedAt: new Date() },
      });
      const assigned = await prisma.shipment.findUniqueOrThrow({ where: { id } });

      let version = assigned.version;
      for (const status of ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY']) {
        const res = await http()
          .patch(`/api/v1/shipments/${id}/status`)
          .set('Authorization', `Bearer ${courierToken}`)
          .send({ status, version })
          .expect(200);
        version = ((res.body as Envelope).data as Record<string, unknown>).version as number;
      }

      const delivered = await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${courierToken}`)
        .send({ status: 'DELIVERED', version, deliveredTo: 'Front Desk' })
        .expect(200);
      const data = (delivered.body as Envelope).data as Record<string, unknown>;
      expect(data.status).toBe('DELIVERED');
      expect(data.deliveredAt).not.toBeNull();
      expect(data.currentCourier).toBeNull();

      const assignment = await prisma.assignment.findFirstOrThrow({ where: { shipmentId: id } });
      expect(assignment.endedAt).not.toBeNull();
      expect(assignment.endReason).toBe('DELIVERED');

      // A proof-of-delivery event follows the status event.
      const events = await prisma.deliveryEvent.findMany({
        where: { shipmentId: id },
        orderBy: { sequence: 'asc' },
      });
      const types = events.map((e) => e.type);
      expect(types[types.length - 1]).toBe('PROOF_OF_DELIVERY');
      expect(types[types.length - 2]).toBe('STATUS_CHANGED');
      expect(events.map((e) => e.sequence)).toEqual(
        Array.from({ length: events.length }, (_v, i) => i + 1),
      );
    });

    it('notifies admins on DELIVERY_FAILED and preserves the assignment', async () => {
      const created = await createShipment(ownerToken);
      const id = created.id as string;
      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);

      const adminUser = await prisma.user.findUniqueOrThrow({
        where: { email: 'p5.admin@example.com' },
      });
      await prisma.assignment.create({
        data: {
          shipmentId: id,
          courierId,
          assignedByUserId: adminUser.id,
          assignedAt: new Date(),
        },
      });
      await prisma.shipment.update({
        where: { id },
        data: {
          status: 'OUT_FOR_DELIVERY',
          currentCourierId: courierId,
          assignedAt: new Date(),
          outForDeliveryAt: new Date(),
        },
      });
      const prepared = await prisma.shipment.findUniqueOrThrow({ where: { id } });

      await http()
        .patch(`/api/v1/shipments/${id}/status`)
        .set('Authorization', `Bearer ${courierToken}`)
        .send({
          status: 'DELIVERY_FAILED',
          version: prepared.version,
          reasonCode: 'RECIPIENT_UNAVAILABLE',
        })
        .expect(200);

      // The active assignment is preserved for a reattempt (Requirement 5.3.24).
      const assignment = await prisma.assignment.findFirstOrThrow({ where: { shipmentId: id } });
      expect(assignment.endedAt).toBeNull();
      const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id } });
      expect(shipment.currentCourierId).toBe(courierId);

      const exceptions = await prisma.notification.findMany({
        where: { shipmentId: id, type: 'DELIVERY_EXCEPTION' },
      });
      expect(exceptions.length).toBeGreaterThanOrEqual(2);
      expect(exceptions.some((n) => n.userId === adminUser.id)).toBe(true);
    });
  });
});
