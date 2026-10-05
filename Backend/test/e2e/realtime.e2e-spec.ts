import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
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

interface Ack {
  success: boolean;
  data?: { shipmentId: string };
  error?: { code: string; message: string };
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
    contactPhone: '+15556660001',
    line1: '100 Orbit Way',
    city: 'Austin',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
  },
  deliveryAddress: {
    contactName: 'Delivery Contact',
    contactPhone: '+15556660002',
    line1: '200 Delivery Ave',
    city: 'Dallas',
    stateOrProvince: 'Texas',
    postalCode: '75201',
    countryCode: 'US',
  },
};

describe('Phase 8 authenticated Socket.IO tracking E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();
  let baseUrl = '';
  let ownerToken = '';
  let otherToken = '';
  let adminToken = '';
  const openSockets: Socket[] = [];

  const http = () => request(app.getHttpServer());

  function connect(auth: Record<string, unknown>): Socket {
    const socket = io(`${baseUrl}/tracking`, {
      transports: ['websocket'],
      auth,
      reconnection: false,
      forceNew: true,
    });
    openSockets.push(socket);
    return socket;
  }

  function waitConnected(socket: Socket): Promise<void> {
    return new Promise((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', (err: unknown) => reject(err));
      setTimeout(() => reject(new Error('connect timeout')), 8000);
    });
  }

  /** Capture the exact `connect_error.data` payload for a rejected handshake. */
  function waitRejected(socket: Socket): Promise<{ code: string; message: string }> {
    return new Promise((resolve, reject) => {
      socket.once(
        'connect_error',
        (err: Error & { data?: { code?: string; message?: string } }) => {
          resolve({ code: err.data?.code ?? '', message: err.data?.message ?? '' });
        },
      );
      socket.once('connect', () => reject(new Error('unexpectedly connected')));
      setTimeout(() => reject(new Error('rejection timeout')), 8000);
    });
  }

  function emitAck(socket: Socket, event: string, payload: unknown): Promise<Ack> {
    return new Promise((resolve, reject) => {
      socket.emit(event, payload, (ack: Ack) => resolve(ack));
      setTimeout(() => reject(new Error('ack timeout')), 8000);
    });
  }

  function waitEvent(socket: Socket, event: string): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      socket.once(event, (payload: Record<string, unknown>) => resolve(payload));
      setTimeout(() => reject(new Error(`${event} timeout`)), 10000);
    });
  }

  async function createShipment(): Promise<string> {
    const res = await http()
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(CREATE_BODY)
      .expect(201);
    return ((res.body as Envelope).data as Record<string, unknown>).id as string;
  }

  beforeAll(async () => {
    await resetDatabase(resetClient);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(loadAppConfig())
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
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
    await app.listen(0);
    resetRateLimits(app);
    const address = app.getHttpServer().address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;

    const owner = await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p8.owner@example.com',
        password: 'Str0ng!pass',
        firstName: 'Socket',
        lastName: 'Owner',
        phone: '+15556661001',
      })
      .expect(201);
    ownerToken = (owner.body as Envelope).data?.accessToken as string;

    const other = await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p8.other@example.com',
        password: 'Str0ng!pass',
        firstName: 'Socket',
        lastName: 'Other',
        phone: '+15556661002',
      })
      .expect(201);
    otherToken = (other.body as Envelope).data?.accessToken as string;

    await http()
      .post('/api/v1/auth/register')
      .send({
        email: 'p8.admin@example.com',
        password: 'Str0ng!pass',
        firstName: 'Socket',
        lastName: 'Admin',
        phone: '+15556661003',
      })
      .expect(201);
    const admin = await prisma.user.update({
      where: { email: 'p8.admin@example.com' },
      data: { role: 'ADMIN' },
    });
    await prisma.customer.deleteMany({ where: { userId: admin.id } });
    const adminLogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'p8.admin@example.com', password: 'Str0ng!pass' })
      .expect(200);
    adminToken = (adminLogin.body as Envelope).data?.accessToken as string;
  }, 90000);

  afterEach(() => {
    for (const socket of openSockets) {
      socket.disconnect();
    }
    openSockets.length = 0;
  });

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  describe('handshake authentication', () => {
    it('rejects a missing token with the exact AUTHENTICATION_REQUIRED payload', async () => {
      const socket = connect({});
      await expect(waitRejected(socket)).resolves.toEqual({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Authentication required',
      });
    });

    it('rejects a malformed token with the exact INVALID_TOKEN payload', async () => {
      const socket = connect({ accessToken: 'not-a-jwt' });
      await expect(waitRejected(socket)).resolves.toEqual({
        code: 'INVALID_TOKEN',
        message: 'Invalid access token',
      });
    });

    it('ignores a token supplied outside handshake.auth.accessToken', async () => {
      const socket = connect({ token: ownerToken });
      await expect(waitRejected(socket)).resolves.toMatchObject({
        code: 'AUTHENTICATION_REQUIRED',
      });
    });

    it('accepts a valid access token', async () => {
      const socket = connect({ accessToken: ownerToken });
      await expect(waitConnected(socket)).resolves.toBeUndefined();
      expect(socket.connected).toBe(true);
    });
  });

  describe('subscription scope and acknowledgements', () => {
    it('lets the owner subscribe and returns the positive ack', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      const ack = await emitAck(socket, 'tracking:subscribe', { shipmentId });
      expect(ack).toEqual({ success: true, data: { shipmentId } });
    });

    it('is idempotent for a repeated authorized subscription', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      await emitAck(socket, 'tracking:subscribe', { shipmentId });
      const again = await emitAck(socket, 'tracking:subscribe', { shipmentId });
      expect(again).toEqual({ success: true, data: { shipmentId } });
    });

    it('denies an out-of-scope shipment with RESOURCE_NOT_FOUND', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: otherToken });
      await waitConnected(socket);
      const ack = await emitAck(socket, 'tracking:subscribe', { shipmentId });
      expect(ack.success).toBe(false);
      expect(ack.error?.code).toBe('RESOURCE_NOT_FOUND');
    });

    it('lets an ADMIN subscribe to any existing shipment', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: adminToken });
      await waitConnected(socket);
      const ack = await emitAck(socket, 'tracking:subscribe', { shipmentId });
      expect(ack.success).toBe(true);
    });

    it('rejects a malformed payload with VALIDATION_ERROR', async () => {
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      for (const payload of [
        {},
        { shipmentId: 'not-a-uuid' },
        { shipmentId: '11111111-2222-4333-8444-555555555555', extra: 1 },
        'string-payload',
      ]) {
        const ack = await emitAck(socket, 'tracking:subscribe', payload);
        expect(ack.success).toBe(false);
        expect(ack.error?.code).toBe('VALIDATION_ERROR');
      }
    });

    it('acknowledges unsubscribe whether or not the room was present', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      const absent = await emitAck(socket, 'tracking:unsubscribe', { shipmentId });
      expect(absent).toEqual({ success: true, data: { shipmentId } });
      await emitAck(socket, 'tracking:subscribe', { shipmentId });
      const present = await emitAck(socket, 'tracking:unsubscribe', { shipmentId });
      expect(present).toEqual({ success: true, data: { shipmentId } });
    });

    it('rate limits the twenty-first subscription operation', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      // Twenty counted operations, then one rejection.
      for (let i = 0; i < 20; i += 1) {
        await emitAck(socket, 'tracking:subscribe', { shipmentId });
      }
      const limited = await emitAck(socket, 'tracking:subscribe', { shipmentId });
      expect(limited.success).toBe(false);
      expect(limited.error?.code).toBe('RATE_LIMITED');
    }, 20000);
  });

  describe('commit-ordered domain events', () => {
    it('delivers shipment:status-updated to the shipment room after commit', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      await emitAck(socket, 'tracking:subscribe', { shipmentId });

      const received = waitEvent(socket, 'shipment:status-updated');
      await http()
        .patch(`/api/v1/shipments/${shipmentId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);

      const payload = await received;
      expect(Object.keys(payload).sort()).toEqual(
        [
          'eventSequence',
          'fromStatus',
          'occurredAt',
          'shipmentId',
          'toStatus',
          'trackingNumber',
          'version',
        ].sort(),
      );
      expect(payload.shipmentId).toBe(shipmentId);
      expect(payload.fromStatus).toBe('CREATED');
      expect(payload.toStatus).toBe('CONFIRMED');
      expect(payload.version).toBe(2);
      // The payload carries no address, customer, or courier contact data.
      expect(JSON.stringify(payload)).not.toContain('Orbit Way');
      expect(JSON.stringify(payload)).not.toContain('@example.com');
    }, 20000);

    it('delivers notification:created to the private user room', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);

      const received = waitEvent(socket, 'notification:created');
      await http()
        .patch(`/api/v1/shipments/${shipmentId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);

      const payload = await received;
      expect(Object.keys(payload).sort()).toEqual(
        ['body', 'createdAt', 'id', 'readAt', 'shipmentId', 'title', 'type'].sort(),
      );
      expect(payload.shipmentId).toBe(shipmentId);
    }, 20000);

    it('does not deliver a shipment event to a socket outside the room', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      // Deliberately not subscribed to the shipment room.
      let delivered = false;
      socket.once('shipment:status-updated', () => {
        delivered = true;
      });
      await http()
        .patch(`/api/v1/shipments/${shipmentId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(delivered).toBe(false);
    }, 20000);

    it('emits nothing for a rejected transition', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      await emitAck(socket, 'tracking:subscribe', { shipmentId });

      let delivered = false;
      socket.once('shipment:status-updated', () => {
        delivered = true;
      });
      // A stale version is rejected, so the transaction rolls back.
      await http()
        .patch(`/api/v1/shipments/${shipmentId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 99 })
        .expect(409);
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(delivered).toBe(false);
    }, 20000);

    it('accepts no business mutation over the socket', async () => {
      const shipmentId = await createShipment();
      const socket = connect({ accessToken: ownerToken });
      await waitConnected(socket);
      // An unsupported client event yields no acknowledgement and no change.
      let acked = false;
      socket.emit('shipment:transition', { shipmentId, status: 'DELIVERED' }, () => {
        acked = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(acked).toBe(false);
      const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
      expect(shipment.status).toBe('CREATED');
    }, 20000);
  });

  describe('revocation and reconnect', () => {
    it('disconnects a socket after the user is deactivated', async () => {
      const reg = await http()
        .post('/api/v1/auth/register')
        .send({
          email: 'p8.deactivate@example.com',
          password: 'Str0ng!pass',
          firstName: 'Socket',
          lastName: 'Gone',
          phone: '+15556661004',
        })
        .expect(201);
      const token = (reg.body as Envelope).data?.accessToken as string;
      const user = await prisma.user.findUniqueOrThrow({
        where: { email: 'p8.deactivate@example.com' },
      });

      const socket = connect({ accessToken: token });
      await waitConnected(socket);

      const disconnected = new Promise<void>((resolve, reject) => {
        socket.once('disconnect', () => resolve());
        setTimeout(() => reject(new Error('disconnect timeout')), 40000);
      });
      await http()
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200);

      await expect(disconnected).resolves.toBeUndefined();
    }, 60000);

    it('requires a new subscription after reconnect and replays nothing', async () => {
      const shipmentId = await createShipment();
      const first = connect({ accessToken: ownerToken });
      await waitConnected(first);
      await emitAck(first, 'tracking:subscribe', { shipmentId });
      first.disconnect();

      const second = connect({ accessToken: ownerToken });
      await waitConnected(second);
      let delivered = false;
      second.once('shipment:status-updated', () => {
        delivered = true;
      });
      await http()
        .patch(`/api/v1/shipments/${shipmentId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'CONFIRMED', version: 1 })
        .expect(200);
      await new Promise((resolve) => setTimeout(resolve, 600));
      // No implicit replay and no inherited room membership.
      expect(delivered).toBe(false);

      // After an explicit resubscription the socket receives later events.
      const ack = await emitAck(second, 'tracking:subscribe', { shipmentId });
      expect(ack.success).toBe(true);
    }, 30000);
  });
});
