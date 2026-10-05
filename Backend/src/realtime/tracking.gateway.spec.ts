import { TrackingGateway } from './tracking.gateway';
import { SocketSessionRegistry, shipmentRoom } from './socket-session.registry';
import { ShutdownRegistry } from '../common/shutdown/shutdown-registry';
import type { Clock } from '../common/ports/clock.port';
import type { JwtService } from '../auth/jwt/jwt.service';
import type { PrismaService } from '../persistence/prisma.service';
import type { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import type { Namespace, Socket } from 'socket.io';

const now = new Date('2026-11-01T10:00:00.000Z');
const nowSeconds = Math.floor(now.getTime() / 1000);
const USER = 'aaaa6666-7777-4888-8999-aaaaaaaaaaaa';
const SHIPMENT = 'bbbb6666-7777-4888-8999-bbbbbbbbbbbb';

const clock: Clock = { now: () => now, monotonicMilliseconds: () => 0 };

interface FakeSocket {
  id: string;
  data: Record<string, unknown>;
  handshake: { auth: Record<string, unknown> };
  rooms: Set<string>;
  disconnected: boolean;
  join: jest.Mock;
  leave: jest.Mock;
  disconnect: jest.Mock;
  on: jest.Mock;
}

function fakeSocket(id = 'socket-1', auth: Record<string, unknown> = {}): FakeSocket {
  const socket: FakeSocket = {
    id,
    data: {},
    handshake: { auth },
    rooms: new Set<string>(),
    disconnected: false,
    join: jest.fn(async (room: string) => {
      socket.rooms.add(room);
    }),
    leave: jest.fn(async (room: string) => {
      socket.rooms.delete(room);
    }),
    disconnect: jest.fn(() => {
      socket.disconnected = true;
    }),
    on: jest.fn(),
  };
  return socket;
}

function harness() {
  const sockets = new Map<string, FakeSocket>();
  const emit = jest.fn();
  const server = {
    sockets,
    to: jest.fn().mockReturnValue({ emit }),
    use: jest.fn(),
  };
  const jwt = {
    verifyAccessToken: jest.fn().mockReturnValue({
      sub: USER,
      role: 'CUSTOMER',
      tokenVersion: 0,
      jti: 'jti-1',
      exp: nowSeconds + 900,
    }),
  };
  const prisma = {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: USER, role: 'CUSTOMER', isActive: true, tokenVersion: 0 }),
      findMany: jest.fn().mockResolvedValue([{ id: USER, isActive: true, tokenVersion: 0 }]),
    },
  };
  const scope = {
    factsFor: jest.fn().mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'customer-1',
      ownCustomerId: 'customer-1',
      ownCourierId: null,
      isOwner: true,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    }),
  };
  const registry = new SocketSessionRegistry();
  const shutdown = new ShutdownRegistry();
  const gateway = new TrackingGateway(
    clock,
    jwt as unknown as JwtService,
    prisma as unknown as PrismaService,
    registry,
    scope as unknown as ShipmentScopeResolver,
    shutdown,
  );
  gateway.server = server as unknown as Namespace;
  return { gateway, server, emit, jwt, prisma, scope, registry, shutdown, sockets };
}

/** Run the installed handshake middleware and return the rejection, if any. */
async function runMiddleware(
  h: ReturnType<typeof harness>,
  socket: FakeSocket,
): Promise<(Error & { data?: { code: string } }) | undefined> {
  h.gateway.afterInit(h.server as unknown as Namespace);
  const middleware = h.server.use.mock.calls[0]?.[0] as (
    s: unknown,
    next: (err?: Error) => void,
  ) => void;
  return new Promise((resolve) => {
    middleware(socket, (err?: Error) => resolve(err as Error & { data?: { code: string } }));
  });
}

async function connectSocket(h: ReturnType<typeof harness>, socket: FakeSocket): Promise<void> {
  const rejection = await runMiddleware(h, socket);
  expect(rejection).toBeUndefined();
  h.sockets.set(socket.id, socket);
  await h.gateway.handleConnection(socket as unknown as Socket);
}

describe('TrackingGateway handshake middleware', () => {
  it('rejects an absent token with AUTHENTICATION_REQUIRED', async () => {
    const h = harness();
    const rejection = await runMiddleware(h, fakeSocket('s1', {}));
    expect(rejection?.data?.code).toBe('AUTHENTICATION_REQUIRED');
  });

  it('rejects an empty token', async () => {
    const h = harness();
    const rejection = await runMiddleware(h, fakeSocket('s1', { accessToken: '' }));
    expect(rejection?.data?.code).toBe('AUTHENTICATION_REQUIRED');
  });

  it('rejects an invalid token with INVALID_TOKEN', async () => {
    const h = harness();
    h.jwt.verifyAccessToken.mockReturnValue(null);
    const rejection = await runMiddleware(h, fakeSocket('s1', { accessToken: 'bad' }));
    expect(rejection?.data?.code).toBe('INVALID_TOKEN');
  });

  it.each([
    ['an absent user', null],
    ['an inactive user', { id: USER, role: 'CUSTOMER', isActive: false, tokenVersion: 0 }],
    ['a stale token version', { id: USER, role: 'CUSTOMER', isActive: true, tokenVersion: 3 }],
    ['a changed role', { id: USER, role: 'ADMIN', isActive: true, tokenVersion: 0 }],
  ])('rejects %s with INVALID_TOKEN', async (_label, user) => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(user);
    const rejection = await runMiddleware(h, fakeSocket('s1', { accessToken: 'token' }));
    expect(rejection?.data?.code).toBe('INVALID_TOKEN');
  });

  it('accepts a valid token and attaches the principal', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    const rejection = await runMiddleware(h, socket);
    expect(rejection).toBeUndefined();
    expect((socket.data as { principal?: { userId: string } }).principal?.userId).toBe(USER);
  });
});

describe('TrackingGateway connection lifecycle', () => {
  it('joins the private user room on connection', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    expect(socket.rooms.has(`user:${USER}`)).toBe(true);
    expect(h.registry.get('s1')).toBeDefined();
  });

  it('disconnects a socket that reaches handleConnection without a principal', async () => {
    const h = harness();
    const socket = fakeSocket('s1');
    await h.gateway.handleConnection(socket as unknown as Socket);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(h.registry.get('s1')).toBeUndefined();
  });

  it('removes the session on disconnect', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    h.gateway.handleDisconnect(socket as unknown as Socket);
    expect(h.registry.get('s1')).toBeUndefined();
  });
});

describe('TrackingGateway subscribe and unsubscribe', () => {
  it('joins the shipment room for an authorized owner', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    const ack = await h.gateway.subscribe(socket as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(ack).toEqual({ success: true, data: { shipmentId: SHIPMENT } });
    expect(socket.rooms.has(shipmentRoom(SHIPMENT))).toBe(true);
  });

  it('returns AUTHENTICATION_REQUIRED for an unknown session', async () => {
    const h = harness();
    const ack = await h.gateway.subscribe(fakeSocket('ghost') as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(ack).toMatchObject({ success: false, error: { code: 'AUTHENTICATION_REQUIRED' } });
  });

  it('rejects a malformed payload with VALIDATION_ERROR', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    const ack = await h.gateway.subscribe(socket as unknown as Socket, { shipmentId: 'bad' });
    expect(ack).toMatchObject({ success: false, error: { code: 'VALIDATION_ERROR' } });
  });

  it('denies an out-of-scope shipment with RESOURCE_NOT_FOUND', async () => {
    const h = harness();
    h.scope.factsFor.mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'other',
      ownCustomerId: 'customer-1',
      ownCourierId: null,
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    });
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    const ack = await h.gateway.subscribe(socket as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(ack).toMatchObject({ success: false, error: { code: 'RESOURCE_NOT_FOUND' } });
  });

  it('denies an absent shipment', async () => {
    const h = harness();
    h.scope.factsFor.mockResolvedValue({
      exists: false,
      shipmentId: SHIPMENT,
      customerId: null,
      ownCustomerId: null,
      ownCourierId: null,
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    });
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    const ack = await h.gateway.subscribe(socket as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(ack).toMatchObject({ success: false, error: { code: 'RESOURCE_NOT_FOUND' } });
  });

  it('rate limits the twenty-first operation', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    for (let i = 0; i < 20; i += 1) {
      await h.gateway.subscribe(socket as unknown as Socket, { shipmentId: SHIPMENT });
    }
    const ack = await h.gateway.subscribe(socket as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(ack).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
  });

  it('unsubscribes idempotently and validates its payload', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);

    const absent = await h.gateway.unsubscribe(socket as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(absent).toEqual({ success: true, data: { shipmentId: SHIPMENT } });

    await h.gateway.subscribe(socket as unknown as Socket, { shipmentId: SHIPMENT });
    const present = await h.gateway.unsubscribe(socket as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(present).toEqual({ success: true, data: { shipmentId: SHIPMENT } });
    expect(socket.rooms.has(shipmentRoom(SHIPMENT))).toBe(false);

    const bad = await h.gateway.unsubscribe(socket as unknown as Socket, { shipmentId: 'x' });
    expect(bad).toMatchObject({ success: false, error: { code: 'VALIDATION_ERROR' } });

    const ghost = await h.gateway.unsubscribe(fakeSocket('ghost') as unknown as Socket, {
      shipmentId: SHIPMENT,
    });
    expect(ghost).toMatchObject({ success: false, error: { code: 'AUTHENTICATION_REQUIRED' } });
  });
});

describe('TrackingGateway emission, eviction, and revalidation', () => {
  it('emits to a room through the namespace', () => {
    const h = harness();
    h.gateway.emitToRoom('shipment:x', 'shipment:status-updated', { a: 1 });
    expect(h.server.to).toHaveBeenCalledWith('shipment:x');
    expect(h.emit).toHaveBeenCalledWith('shipment:status-updated', { a: 1 });
  });

  it('is a no-op when the namespace is not yet bound', () => {
    const h = harness();
    (h.gateway as unknown as { server: undefined }).server = undefined;
    expect(() => h.gateway.emitToRoom('r', 'e', {})).not.toThrow();
  });

  it('evicts only the targeted users from a room', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    await h.gateway.subscribe(socket as unknown as Socket, { shipmentId: SHIPMENT });

    await h.gateway.evictRoom(shipmentRoom(SHIPMENT), ['someone-else']);
    expect(socket.rooms.has(shipmentRoom(SHIPMENT))).toBe(true);

    await h.gateway.evictRoom(shipmentRoom(SHIPMENT), [USER]);
    expect(socket.rooms.has(shipmentRoom(SHIPMENT))).toBe(false);
  });

  it('disconnects every socket of one user', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    h.gateway.disconnectUser(USER);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(h.registry.get('s1')).toBeUndefined();
  });

  it('disconnects an expired session during the sweep', async () => {
    const h = harness();
    h.jwt.verifyAccessToken.mockReturnValue({
      sub: USER,
      role: 'CUSTOMER',
      tokenVersion: 0,
      jti: 'jti-1',
      exp: nowSeconds - 1,
    });
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    await h.gateway.revalidate();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it.each([
    ['an inactive user', []],
    ['a changed token version', [{ id: USER, isActive: true, tokenVersion: 9 }]],
  ])('disconnects on %s during the sweep', async (_label, users) => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    h.prisma.user.findMany.mockResolvedValue(users);
    await h.gateway.revalidate();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('keeps a valid session during the sweep', async () => {
    const h = harness();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    await h.gateway.revalidate();
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(h.registry.get('s1')).toBeDefined();
  });

  it('returns early and survives a failed sweep query', async () => {
    const h = harness();
    await expect(h.gateway.revalidate()).resolves.toBeUndefined();

    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    h.prisma.user.findMany.mockRejectedValue(new Error('database down'));
    await expect(h.gateway.revalidate()).resolves.toBeUndefined();
  });

  it('clears timers and sessions on destroy', async () => {
    const h = harness();
    h.gateway.onModuleInit();
    const socket = fakeSocket('s1', { accessToken: 'token' });
    await connectSocket(h, socket);
    h.gateway.onModuleDestroy();
    expect(h.registry.size).toBe(0);
    await h.shutdown.runAll();
  });
});
