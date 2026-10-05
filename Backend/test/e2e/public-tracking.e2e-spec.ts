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
  error?: { code: string; message: string };
  meta?: Record<string, unknown>;
}

const PUBLIC_PATH = '/api/v1/public/tracking';

describe('Phase 11 public tracking E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let adminToken = '';
  let ownerToken = '';
  let trackingNumber = '';
  let shipmentId = '';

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

    const owner = await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p11.owner@example.com',
        password: 'Str0ng!pass',
        firstName: 'Public',
        lastName: 'Owner',
        phone: '+15559991001',
      })
      .expect(201);
    ownerToken = (owner.body as Envelope).data?.accessToken as string;

    await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p11.admin@example.com',
        password: 'Str0ng!pass',
        firstName: 'Public',
        lastName: 'Admin',
        phone: '+15559991002',
      })
      .expect(201);
    const admin = await prisma.user.update({
      where: { email: 'p11.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    await prisma.customer.deleteMany({ where: { userId: admin.id } });
    const adminLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p11.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;

    const created = await http()
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        serviceLevel: 'EXPRESS',
        pickupAddress: {
          contactName: 'Secret Pickup Person',
          contactPhone: '+15559992001',
          line1: '742 Evergreen Terrace',
          city: 'Austin',
          stateOrProvince: 'Texas',
          postalCode: '78701',
          countryCode: 'US',
        },
        deliveryAddress: {
          contactName: 'Secret Delivery Person',
          contactPhone: '+15559992002',
          line1: '13 Hidden Alley',
          city: 'Dallas',
          stateOrProvince: 'Texas',
          postalCode: '75201',
          countryCode: 'US',
        },
        package: {
          description: 'Unmarked crate',
          weightGrams: 1500,
          lengthMm: 300,
          widthMm: 200,
          heightMm: 150,
          declaredValueCents: 2500,
          currency: 'USD',
        },
      })
      .expect(201);
    const data = (created.body as Envelope).data as Record<string, unknown>;
    shipmentId = data.id as string;
    trackingNumber = data.trackingNumber as string;

    await http()
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CONFIRMED', version: 1 })
      .expect(200);
  }, 120000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('successful projection', () => {
    it('returns exactly the allowed public fields without authentication', async () => {
      const res = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const body = res.body as Envelope;
      expect(body.success).toBe(true);
      const view = body.data as Record<string, unknown>;
      expect(Object.keys(view).sort()).toEqual(
        [
          'deliveredAt',
          'destination',
          'estimatedDeliveryAt',
          'events',
          'lastUpdatedAt',
          'origin',
          'serviceLevel',
          'status',
          'trackingNumber',
        ].sort(),
      );
      expect(view.trackingNumber).toBe(trackingNumber);
      expect(view.serviceLevel).toBe('EXPRESS');
      expect(Object.keys(view.origin as object).sort()).toEqual([
        'city',
        'countryCode',
        'stateOrProvince',
      ]);
      expect((view.origin as Record<string, unknown>).city).toBe('Austin');
      expect((view.destination as Record<string, unknown>).city).toBe('Dallas');
    });

    it('discloses no identifier, contact value, street line, or package data', async () => {
      const res = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const serialized = JSON.stringify((res.body as Envelope).data);
      for (const forbidden of [
        shipmentId,
        'Secret Pickup Person',
        'Secret Delivery Person',
        '+1555999',
        '742 Evergreen Terrace',
        '13 Hidden Alley',
        '78701',
        '75201',
        'Unmarked crate',
        'p11.owner@example.com',
        'sequence',
        'fromStatus',
        'visibility',
        'reasonCode',
        'actorUserId',
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    });

    it('limits each event to the five allowed fields and includes only PUBLIC events', async () => {
      const res = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const events = ((res.body as Envelope).data as Record<string, unknown>).events as Array<
        Record<string, unknown>
      >;
      expect(events.length).toBeGreaterThan(0);
      for (const event of events) {
        expect(Object.keys(event).sort()).toEqual([
          'description',
          'locationText',
          'occurredAt',
          'toStatus',
          'type',
        ]);
      }
      const internalCount = await prisma.deliveryEvent.count({
        where: { shipmentId, visibility: 'INTERNAL' },
      });
      const publicCount = await prisma.deliveryEvent.count({
        where: { shipmentId, visibility: 'PUBLIC' },
      });
      expect(events).toHaveLength(publicCount);
      expect(publicCount + internalCount).toBeGreaterThanOrEqual(publicCount);
    });

    it('returns public cache headers and a quoted ETag', async () => {
      const res = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      expect(res.headers['cache-control']).toBe('public, max-age=30');
      expect(res.headers.etag).toMatch(/^"[A-Za-z0-9_-]+"$/);
    });

    it('executes zero database writes', async () => {
      const before = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      const audits = await prisma.audit.count();
      await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const after = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      expect(after.version).toBe(before.version);
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
      expect(await prisma.audit.count()).toBe(audits);
    });
  });

  describe('conditional requests', () => {
    it('returns the same ETag for two identical requests', async () => {
      const first = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const second = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      expect(second.headers.etag).toBe(first.headers.etag);
    });

    it('returns 304 with zero body bytes for a matching validator', async () => {
      const first = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const etag = first.headers.etag as string;
      const res = await http()
        .get(`${PUBLIC_PATH}/${trackingNumber}`)
        .set('If-None-Match', etag)
        .expect(304);
      expect(res.headers.etag).toBe(etag);
      expect(res.headers['cache-control']).toBe('public, max-age=30');
      expect(res.text === '' || res.text === undefined).toBe(true);
      expect(Object.keys(res.body as object)).toHaveLength(0);
    });

    it('returns 304 for a complete comma-separated member and for the wildcard', async () => {
      const first = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const etag = first.headers.etag as string;
      await http()
        .get(`${PUBLIC_PATH}/${trackingNumber}`)
        .set('If-None-Match', `"other", ${etag}`)
        .expect(304);
      await http().get(`${PUBLIC_PATH}/${trackingNumber}`).set('If-None-Match', '*').expect(304);
    });

    it('returns 200 for a non-matching or weak validator', async () => {
      const first = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const etag = first.headers.etag as string;
      await http()
        .get(`${PUBLIC_PATH}/${trackingNumber}`)
        .set('If-None-Match', '"stale-value"')
        .expect(200);
      await http()
        .get(`${PUBLIC_PATH}/${trackingNumber}`)
        .set('If-None-Match', `W/${etag}`)
        .expect(200);
    });

    it('changes the ETag when the public representation changes', async () => {
      const before = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      const current = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      await http()
        .patch(`/api/v1/shipments/${shipmentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: 'CANCELLED',
          version: current.version,
          reasonCode: 'CUSTOMER_REQUEST',
          note: 'Customer cancelled',
        })
        .expect(200);
      const after = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(200);
      expect(after.headers.etag).not.toBe(before.headers.etag);
      // The stale validator no longer matches.
      await http()
        .get(`${PUBLIC_PATH}/${trackingNumber}`)
        .set('If-None-Match', before.headers.etag as string)
        .expect(200);
    });
  });

  describe('uniform failure', () => {
    it.each([
      ['lowercase', 'orb-abc123xyz789'],
      ['too short', 'ORB-ABC'],
      ['too long', 'ORB-ABC123XYZ7890'],
      ['wrong prefix', 'XRB-ABC123XYZ789'],
      ['unknown but well formed', 'ORB-ZZZZZZZZZZZZ'],
      ['injection attempt', 'ORB-%27OR1%3D1--'],
    ])('returns the identical 404 for a %s tracking number', async (_label, value) => {
      const res = await http().get(`${PUBLIC_PATH}/${value}`).expect(404);
      expect((res.body as Envelope).error).toEqual({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Tracking resource not found',
      });
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers.etag).toBeUndefined();
    });

    it('produces byte-identical error objects for malformed and unknown inputs', async () => {
      const malformed = await http().get(`${PUBLIC_PATH}/not-a-tracking-number`).expect(404);
      const unknown = await http().get(`${PUBLIC_PATH}/ORB-QQQQQQQQQQQQ`).expect(404);
      expect(JSON.stringify((malformed.body as Envelope).error)).toBe(
        JSON.stringify((unknown.body as Envelope).error),
      );
    });

    it('executes zero database writes on a 404', async () => {
      const audits = await prisma.audit.count();
      const shipments = await prisma.shipment.count();
      await http().get(`${PUBLIC_PATH}/ORB-QQQQQQQQQQQQ`).expect(404);
      expect(await prisma.audit.count()).toBe(audits);
      expect(await prisma.shipment.count()).toBe(shipments);
    });
  });

  describe('rolling admission', () => {
    it('admits sixty requests then rejects the sixty-first with a bounded Retry-After', async () => {
      resetRateLimits(app);
      for (let i = 0; i < 60; i += 1) {
        const res = await http().get(`${PUBLIC_PATH}/${trackingNumber}`);
        expect([200, 304]).toContain(res.status);
      }
      const limited = await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(429);
      expect((limited.body as Envelope).error?.code).toBe('RATE_LIMITED');
      expect(limited.headers['cache-control']).toBe('no-store');
      expect(limited.headers.etag).toBeUndefined();
      const retry = Number(limited.headers['retry-after']);
      expect(retry).toBeGreaterThanOrEqual(1);
      expect(retry).toBeLessThanOrEqual(300);
    }, 120000);

    it('counts a 404 outcome against the same window', async () => {
      resetRateLimits(app);
      for (let i = 0; i < 60; i += 1) {
        await http().get(`${PUBLIC_PATH}/ORB-QQQQQQQQQQQQ`).expect(404);
      }
      await http().get(`${PUBLIC_PATH}/${trackingNumber}`).expect(429);
      resetRateLimits(app);
    }, 120000);
  });
});
