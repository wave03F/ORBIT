import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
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

const BASE_URL = 'https://track.orbit.test';

function decodePng(body: Buffer): string | null {
  const png = PNG.sync.read(body);
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data ?? null;
}

describe('Phase 10 QR access E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();

  let adminToken = '';
  let ownerToken = '';
  let otherCustomerToken = '';
  let assignedCourierToken = '';
  let idleCourierToken = '';
  let shipmentId = '';
  let trackingNumber = '';
  let assignedCourierId = '';

  const http = () => request(app.getHttpServer());

  async function register(email: string, phone: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, password: 'Str0ng!pass', firstName: 'Qr', lastName: 'User', phone })
      .expect(201);
    return (res.body as Envelope).data?.accessToken as string;
  }

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'Str0ng!pass' })
      .expect(200);
    return (res.body as Envelope).data?.accessToken as string;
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

    ownerToken = await register('qr.owner@example.com', '+15558881001');
    otherCustomerToken = await register('qr.other@example.com', '+15558881002');

    await register('qr.admin@example.com', '+15558881003');
    const admin = await prisma.user.update({
      where: { email: 'qr.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    await prisma.customer.deleteMany({ where: { userId: admin.id } });
    adminToken = await login('qr.admin@example.com');

    for (const [email, code, phone] of [
      ['qr.courier1@example.com', 'ORB-C-QR0001', '+15558881004'],
      ['qr.courier2@example.com', 'ORB-C-QR0002', '+15558881005'],
    ] as const) {
      await http()
        .post('/api/v1/couriers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email,
          password: 'Str0ng!pass',
          firstName: 'Qr',
          lastName: 'Courier',
          phone,
          employeeCode: code,
          vehicleType: 'VAN',
        })
        .expect(201);
    }
    assignedCourierToken = await login('qr.courier1@example.com');
    idleCourierToken = await login('qr.courier2@example.com');
    const assignedCourier = await prisma.courier.findFirstOrThrow({
      where: { employeeCode: 'ORB-C-QR0001' },
    });
    assignedCourierId = assignedCourier.id;

    const created = await http()
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        serviceLevel: 'STANDARD',
        pickupAddress: {
          contactName: 'Pickup Contact',
          contactPhone: '+15558882001',
          line1: '1 Pickup Road',
          city: 'Austin',
          stateOrProvince: 'Texas',
          postalCode: '78701',
          countryCode: 'US',
        },
        deliveryAddress: {
          contactName: 'Delivery Contact',
          contactPhone: '+15558882002',
          line1: '2 Delivery Road',
          city: 'Dallas',
          stateOrProvince: 'Texas',
          postalCode: '75201',
          countryCode: 'US',
        },
        package: {
          description: 'Documents',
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

    // Confirm and assign so one courier holds the active assignment.
    const confirmed = await http()
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CONFIRMED', version: 1 })
      .expect(200);
    const version = ((confirmed.body as Envelope).data as Record<string, unknown>)
      .version as number;
    await http()
      .post(`/api/v1/shipments/${shipmentId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courierId: assignedCourierId, version })
      .expect(200);
  }, 120000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('GET /shipments/:shipmentId/qr', () => {
    it('returns a PNG decoding to the canonical payload for the owner', async () => {
      const res = await http()
        .get(`/api/v1/shipments/${shipmentId}/qr`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(res.headers['content-type']).toContain('image/png');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(Buffer.isBuffer(res.body)).toBe(true);
      expect(decodePng(res.body as Buffer)).toBe(`${BASE_URL}/${trackingNumber}`);
    });

    it('returns the same image for the active courier and for an ADMIN', async () => {
      for (const token of [assignedCourierToken, adminToken]) {
        const res = await http()
          .get(`/api/v1/shipments/${shipmentId}/qr`)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);
        expect(decodePng(res.body as Buffer)).toBe(`${BASE_URL}/${trackingNumber}`);
      }
    });

    it('exposes no internal identifier or PII in the decoded payload', async () => {
      const res = await http()
        .get(`/api/v1/shipments/${shipmentId}/qr`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const decoded = decodePng(res.body as Buffer) ?? '';
      expect(decoded).not.toContain(shipmentId);
      expect(decoded).not.toContain('@example.com');
      expect(decoded).not.toContain('Pickup Contact');
      expect(decoded).not.toMatch(/\+1555/);
      expect(decoded).toBe(`${BASE_URL}/${trackingNumber}`);
    });

    it('writes nothing: version, status, and audit count are unchanged', async () => {
      const before = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      const auditsBefore = await prisma.audit.count();
      await http()
        .get(`/api/v1/shipments/${shipmentId}/qr`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const after = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      expect(after.version).toBe(before.version);
      expect(after.status).toBe(before.status);
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
      expect(await prisma.audit.count()).toBe(auditsBefore);
    });

    it('400s a non-canonical shipment id with an error envelope, not image data', async () => {
      const res = await http()
        .get('/api/v1/shipments/not-a-uuid/qr')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      expect((res.body as Envelope).error?.code).toBe('VALIDATION_ERROR');
      expect(res.headers['content-type']).toContain('application/json');
    });

    it('404s an absent shipment and an out-of-scope caller without disclosure', async () => {
      const absent = await http()
        .get('/api/v1/shipments/33333333-3333-4333-8333-333333333333/qr')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
      expect((absent.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');

      for (const token of [otherCustomerToken, idleCourierToken]) {
        const denied = await http()
          .get(`/api/v1/shipments/${shipmentId}/qr`)
          .set('Authorization', `Bearer ${token}`)
          .expect(404);
        expect((denied.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
        expect(JSON.stringify(denied.body)).not.toContain(trackingNumber);
      }
    });

    it('401s without a token', async () => {
      await http().get(`/api/v1/shipments/${shipmentId}/qr`).expect(401);
    });
  });

  describe('POST /qr/resolve', () => {
    it('resolves a canonical payload for an ADMIN and returns a shipment summary', async () => {
      const res = await http()
        .post('/api/v1/qr/resolve')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ payload: `${BASE_URL}/${trackingNumber}` })
        .expect(200);
      const data = (res.body as Envelope).data as Record<string, unknown>;
      expect(data.trackingNumber).toBe(trackingNumber);
      expect(data.id).toBe(shipmentId);
      expect(res.status).toBeLessThan(300);
    });

    it('appends exactly one sanitized audit record that omits the payload', async () => {
      const before = await prisma.audit.count({ where: { action: 'qr.resolve' } });
      await http()
        .post('/api/v1/qr/resolve')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ payload: `${BASE_URL}/${trackingNumber}` })
        .expect(200);
      expect(await prisma.audit.count({ where: { action: 'qr.resolve' } })).toBe(before + 1);
      const record = await prisma.audit.findFirstOrThrow({
        where: { action: 'qr.resolve' },
        orderBy: { createdAt: 'desc' },
      });
      expect(record.entityType).toBe('Shipment');
      expect(record.entityId).toBe(shipmentId);
      expect(JSON.stringify(record.afterState)).not.toContain(BASE_URL);
      expect(JSON.stringify(record.afterState)).not.toContain(trackingNumber);
    });

    it('resolves for the courier on the active assignment', async () => {
      const res = await http()
        .post('/api/v1/qr/resolve')
        .set('Authorization', `Bearer ${assignedCourierToken}`)
        .send({ payload: `${BASE_URL}/${trackingNumber}` })
        .expect(200);
      expect(((res.body as Envelope).data as Record<string, unknown>).trackingNumber).toBe(
        trackingNumber,
      );
    });

    it('403s a CUSTOMER before payload parsing', async () => {
      const res = await http()
        .post('/api/v1/qr/resolve')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ payload: 'total garbage' })
        .expect(403);
      expect((res.body as Envelope).error?.code).toBe('FORBIDDEN');
    });

    it('404s for a courier without an active assignment', async () => {
      const res = await http()
        .post('/api/v1/qr/resolve')
        .set('Authorization', `Bearer ${idleCourierToken}`)
        .send({ payload: `${BASE_URL}/${trackingNumber}` })
        .expect(404);
      expect((res.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
      expect(JSON.stringify(res.body)).not.toContain(shipmentId);
    });

    it('404s a canonical payload for an unknown tracking number', async () => {
      const res = await http()
        .post('/api/v1/qr/resolve')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ payload: `${BASE_URL}/ORB-ZZZZZZZZZZZZ` })
        .expect(404);
      expect((res.body as Envelope).error?.code).toBe('RESOURCE_NOT_FOUND');
    });

    it.each([
      ['foreign origin', `https://evil.test/${'ORB-ABC123XYZ789'}`],
      ['trailing slash', `${BASE_URL}/ORB-ABC123XYZ789/`],
      ['query string', `${BASE_URL}/ORB-ABC123XYZ789?a=1`],
      ['fragment', `${BASE_URL}/ORB-ABC123XYZ789#f`],
      ['lowercase', `${BASE_URL}/orb-abc123xyz789`],
      ['percent-encoded', `${BASE_URL}%2FORB-ABC123XYZ789`],
      ['extra path', `${BASE_URL}/extra/ORB-ABC123XYZ789`],
      ['scheme only', 'javascript:alert(1)'],
      ['bare tracking', 'ORB-ABC123XYZ789'],
      ['oversized', `${BASE_URL}/${'A'.repeat(2048)}`],
    ])('400s the %s payload', async (_label, payload) => {
      const res = await http()
        .post('/api/v1/qr/resolve')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ payload })
        .expect(400);
      expect((res.body as Envelope).error?.code).toBe('VALIDATION_ERROR');
    });

    it('400s a body that is not exactly { payload: string }', async () => {
      for (const body of [
        {},
        { payload: '' },
        { payload: 123 },
        { payload: `${BASE_URL}/${'ORB-ABC123XYZ789'}`, extra: 1 },
        { Payload: `${BASE_URL}/${'ORB-ABC123XYZ789'}` },
      ]) {
        const res = await http()
          .post('/api/v1/qr/resolve')
          .set('Authorization', `Bearer ${adminToken}`)
          .send(body)
          .expect(400);
        expect((res.body as Envelope).error?.code).toBe('VALIDATION_ERROR');
      }
    });

    it('never returns a 3xx response and never mutates shipment state', async () => {
      const before = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      const assignmentsBefore = await prisma.assignment.count({ where: { shipmentId } });
      const eventsBefore = await prisma.deliveryEvent.count({ where: { shipmentId } });

      for (const payload of [
        `${BASE_URL}/${trackingNumber}`,
        `${BASE_URL}/${trackingNumber}/`,
        `https://evil.test/${trackingNumber}`,
      ]) {
        const res = await http()
          .post('/api/v1/qr/resolve')
          .set('Authorization', `Bearer ${adminToken}`)
          .redirects(0)
          .send({ payload });
        // Only the 3xx range is prohibited; a 400 rejection is expected for a
        // noncanonical payload (Requirement 10.1.18).
        expect(res.status >= 300 && res.status < 400).toBe(false);
        expect(res.headers.location).toBeUndefined();
      }

      const after = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      expect(after.status).toBe(before.status);
      expect(after.version).toBe(before.version);
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
      expect(await prisma.assignment.count({ where: { shipmentId } })).toBe(assignmentsBefore);
      expect(await prisma.deliveryEvent.count({ where: { shipmentId } })).toBe(eventsBefore);
    });

    it('401s without a token', async () => {
      await http()
        .post('/api/v1/qr/resolve')
        .send({ payload: `${BASE_URL}/${trackingNumber}` })
        .expect(401);
    });
  });
});
