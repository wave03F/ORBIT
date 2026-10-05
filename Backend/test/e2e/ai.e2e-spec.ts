import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import dns from 'node:dns';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG } from '../../src/config/app-config';
import type { AppConfig } from '../../src/config/app-config';
import { loadAppConfig } from '../../src/config/config.loader';
import { PrismaService } from '../../src/persistence/prisma.service';
import { createTestPrisma, resetDatabase } from '../integration/prisma-test.helper';
import { resetRateLimits } from './rate-limit.helper';

interface Envelope {
  success: boolean;
  data?: Record<string, unknown>;
  error?: { code: string; message: string };
}

/**
 * Phase 12 E2E. The suite runs with `OLLAMA_ENABLED` false, which is the
 * default deployment shape: every non-AI operation must work and the AI route
 * must short-circuit without any query, audit, or outbound call.
 */
describe('Phase 12 optional AI integration E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let adminToken = '';
  let ownerToken = '';
  let otherToken = '';
  let shipmentId = '';
  let trackingNumber = '';

  const http2 = () => request(app.getHttpServer());

  beforeAll(async () => {
    await resetDatabase(resetClient);
    const base = loadAppConfig();
    const config: AppConfig = {
      ...base,
      ollama: { enabled: false, timeoutMs: base.ollama.timeoutMs },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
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

    const owner = await http2()
      .post('/api/v1/auth/register')
      .send({
        email: 'p12.owner@example.com',
        password: 'Str0ng!pass',
        firstName: 'Ai',
        lastName: 'Owner',
        phone: '+15550001001',
      })
      .expect(201);
    ownerToken = (owner.body as Envelope).data?.accessToken as string;

    const other = await http2()
      .post('/api/v1/auth/register')
      .send({
        email: 'p12.other@example.com',
        password: 'Str0ng!pass',
        firstName: 'Ai',
        lastName: 'Other',
        phone: '+15550001002',
      })
      .expect(201);
    otherToken = (other.body as Envelope).data?.accessToken as string;

    await http2()
      .post('/api/v1/auth/register')
      .send({
        email: 'p12.admin@example.com',
        password: 'Str0ng!pass',
        firstName: 'Ai',
        lastName: 'Admin',
        phone: '+15550001003',
      })
      .expect(201);
    const admin = await prisma.user.update({
      where: { email: 'p12.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    await prisma.customer.deleteMany({ where: { userId: admin.id } });
    const adminLogin = await http2()
      .post('/api/v1/auth/login')
      .send({ email: 'p12.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;

    const created = await http2()
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        serviceLevel: 'STANDARD',
        pickupAddress: {
          contactName: 'Pickup Contact',
          contactPhone: '+15550002001',
          line1: '1 Pickup Road',
          city: 'Austin',
          stateOrProvince: 'Texas',
          postalCode: '78701',
          countryCode: 'US',
        },
        deliveryAddress: {
          contactName: 'Delivery Contact',
          contactPhone: '+15550002002',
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
  }, 120000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  // The AI window is only 10 per 300 s, so each test starts from a clean
  // admission state (Requirement 14.1.4).
  beforeEach(() => {
    resetRateLimits(app);
  });

  const summaryPath = () => `/api/v1/ai/shipments/${shipmentId}/summary`;

  describe('disabled feature', () => {
    it('404s FEATURE_DISABLED with no-store for every authorized role', async () => {
      for (const token of [ownerToken, adminToken]) {
        const res = await http2()
          .post(summaryPath())
          .set('Authorization', `Bearer ${token}`)
          .send({})
          .expect(404);
        expect((res.body as Envelope).error?.code).toBe('FEATURE_DISABLED');
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.headers.etag).toBeUndefined();
      }
    });

    it('writes no audit record and makes no outbound call', async () => {
      const audits = await prisma.audit.count();
      const lookup = jest.spyOn(dns, 'lookup');
      // The Ollama client uses global fetch; supertest drives the app over
      // http.request, so fetch is the precise outbound-call probe here.
      const originalFetch = global.fetch;
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy as unknown as typeof fetch;
      try {
        await http2()
          .post(summaryPath())
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ question: 'Where is my parcel?' })
          .expect(404);
        expect(await prisma.audit.count()).toBe(audits);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(lookup).not.toHaveBeenCalled();
      } finally {
        global.fetch = originalFetch;
        lookup.mockRestore();
      }
    });

    it('preserves every domain record', async () => {
      const before = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      const events = await prisma.deliveryEvent.count({ where: { shipmentId } });
      await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(404);
      const after = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      expect(after.status).toBe(before.status);
      expect(after.version).toBe(before.version);
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
      expect(await prisma.deliveryEvent.count({ where: { shipmentId } })).toBe(events);
    });
  });

  describe('request validation precedes the feature check', () => {
    it('401s without a token', async () => {
      await http2().post(summaryPath()).send({}).expect(401);
    });

    it('400s a non-canonical shipment id', async () => {
      const res = await http2()
        .post('/api/v1/ai/shipments/not-a-uuid/summary')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(400);
      expect((res.body as Envelope).error?.code).toBe('VALIDATION_ERROR');
    });

    it.each([
      ['unknown field', { question: 'hi', extra: 1 }],
      ['non-string question', { question: 42 }],
      ['empty question', { question: '' }],
      ['whitespace question', { question: '   ' }],
      ['control character', { question: 'bad\u0000question' }],
      ['too long', { question: 'x'.repeat(501) }],
    ])('400s a body with a %s', async (_label, body) => {
      const res = await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body)
        .expect(400);
      expect((res.body as Envelope).error?.code).toBe('VALIDATION_ERROR');
    });

    it('accepts an empty body and a maximum-length question shape', async () => {
      // Both are DTO-valid, so they reach the disabled short-circuit.
      await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(404);
      await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ question: 'x'.repeat(500) })
        .expect(404);
    });

    it('performs no domain write for any rejected body', async () => {
      const audits = await prisma.audit.count();
      await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ question: 'x'.repeat(501) })
        .expect(400);
      expect(await prisma.audit.count()).toBe(audits);
    });
  });

  describe('AI independence', () => {
    it('serves liveness and readiness without Ollama', async () => {
      await http2().get('/api/v1/health').expect(200);
      const ready = await http2().get('/api/v1/health/ready').expect(200);
      expect(JSON.stringify(ready.body)).not.toContain('ollama');
    });

    it('serves core shipment and public tracking operations without Ollama', async () => {
      await http2()
        .get(`/api/v1/shipments/${shipmentId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      await http2().get(`/api/v1/public/tracking/${trackingNumber}`).expect(200);
      await http2()
        .get('/api/v1/admin/analytics/overview')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });

    it('404s an out-of-scope caller the same way as the disabled feature', async () => {
      // The feature check runs first, so an out-of-scope caller also sees 404.
      const res = await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${otherToken}`)
        .send({})
        .expect(404);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(res.body)).not.toContain(trackingNumber);
    });
  });

  describe('per-user admission', () => {
    it('admits ten requests then rejects the eleventh with a bounded Retry-After', async () => {
      resetRateLimits(app);
      for (let i = 0; i < 10; i += 1) {
        await http2()
          .post(summaryPath())
          .set('Authorization', `Bearer ${adminToken}`)
          .send({})
          .expect(404);
      }
      const limited = await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(429);
      expect((limited.body as Envelope).error?.code).toBe('RATE_LIMITED');
      expect(limited.headers['cache-control']).toBe('no-store');
      const retry = Number(limited.headers['retry-after']);
      expect(retry).toBeGreaterThanOrEqual(1);
      expect(retry).toBeLessThanOrEqual(300);
    }, 60000);

    it('keeps a separate window per user', async () => {
      // Exhaust the admin window only; the owner window is untouched.
      for (let i = 0; i < 10; i += 1) {
        await http2()
          .post(summaryPath())
          .set('Authorization', `Bearer ${adminToken}`)
          .send({})
          .expect(404);
      }
      await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(429);
      await http2()
        .post(summaryPath())
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({})
        .expect(404);
    }, 60000);
  });
});
