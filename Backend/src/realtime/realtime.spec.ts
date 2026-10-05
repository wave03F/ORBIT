import {
  MAX_SHIPMENT_ROOMS,
  MAX_SUBSCRIPTION_OPS,
  shipmentRoom,
  SocketSessionRegistry,
  SUBSCRIPTION_WINDOW_MS,
  userRoom,
} from './socket-session.registry';
import {
  CONNECT_ERRORS,
  eventNameForKind,
  negativeAck,
  parseSubscriptionPayload,
  positiveAck,
  SERVER_EVENT_NAMES,
} from './subscription.contract';
import { RealtimePostCommitDispatcher } from './realtime-post-commit.dispatcher';
import type { TrackingGateway } from './tracking.gateway';
import type { PostCommitDispatcherHolder } from '../common/realtime/post-commit-dispatcher.holder';
import type { AuthPrincipal } from '../common/contracts/request-context';
import type { Committed } from '../common/contracts/transaction';

const SHIPMENT = '11111111-2222-4333-8444-555555555555';

function principal(overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    userId: 'user-1',
    role: 'CUSTOMER',
    tokenVersion: 0,
    accessJti: 'jti-1',
    expiresAtEpochSeconds: 2_000_000_000,
    ...overrides,
  };
}

describe('room name helpers', () => {
  it('builds the private and shipment room names', () => {
    expect(userRoom('user-1')).toBe('user:user-1');
    expect(shipmentRoom(SHIPMENT)).toBe(`shipment:${SHIPMENT}`);
  });
});

describe('SocketSessionRegistry', () => {
  it('registers, finds, and removes sessions with a user index', () => {
    const registry = new SocketSessionRegistry();
    registry.register('socket-1', principal());
    registry.register('socket-2', principal());
    expect(registry.size).toBe(2);
    expect(registry.forUser('user-1')).toHaveLength(2);
    expect(registry.get('socket-1')?.principal.userId).toBe('user-1');

    registry.remove('socket-1');
    expect(registry.size).toBe(1);
    registry.remove('socket-2');
    expect(registry.forUser('user-1')).toHaveLength(0);
    // Removing an unknown socket is a no-op.
    registry.remove('missing');
    expect(registry.size).toBe(0);
  });

  it('counts every operation and rejects the twenty-first in the window', () => {
    const registry = new SocketSessionRegistry();
    registry.register('socket-1', principal());
    for (let i = 0; i < MAX_SUBSCRIPTION_OPS; i += 1) {
      expect(registry.admitOperation('socket-1', 1000 + i)).toBe(true);
    }
    expect(registry.admitOperation('socket-1', 1000 + MAX_SUBSCRIPTION_OPS)).toBe(false);
    // After the window elapses, capacity returns.
    expect(registry.admitOperation('socket-1', 1000 + SUBSCRIPTION_WINDOW_MS + 1)).toBe(true);
  });

  it('rejects operations for an unknown socket', () => {
    const registry = new SocketSessionRegistry();
    expect(registry.admitOperation('missing', 1)).toBe(false);
  });

  it('caps shipment rooms at fifty and excludes repeats from the cap', () => {
    const registry = new SocketSessionRegistry();
    registry.register('socket-1', principal());
    for (let i = 0; i < MAX_SHIPMENT_ROOMS; i += 1) {
      const room = `shipment:room-${i}`;
      expect(registry.atRoomCapacity('socket-1', room)).toBe(false);
      registry.addRoom('socket-1', room);
    }
    expect(registry.atRoomCapacity('socket-1', 'shipment:room-new')).toBe(true);
    // An already-held room is never blocked by the cap.
    expect(registry.atRoomCapacity('socket-1', 'shipment:room-0')).toBe(false);
    expect(registry.atRoomCapacity('missing', 'shipment:x')).toBe(true);
  });

  it('tracks room membership and finds sessions in a room', () => {
    const registry = new SocketSessionRegistry();
    registry.register('socket-1', principal());
    const room = shipmentRoom(SHIPMENT);
    registry.addRoom('socket-1', room);
    expect(registry.sessionsInRoom(room)).toHaveLength(1);
    registry.removeRoom('socket-1', room);
    expect(registry.sessionsInRoom(room)).toHaveLength(0);
  });

  it('reports sessions whose token already expired', () => {
    const registry = new SocketSessionRegistry();
    registry.register('socket-1', principal({ expiresAtEpochSeconds: 100 }));
    registry.register('socket-2', principal({ expiresAtEpochSeconds: 5_000 }));
    const expired = registry.expiredSessions(1_000);
    expect(expired.map((s) => s.socketId)).toEqual(['socket-1']);
  });

  it('clears every session', () => {
    const registry = new SocketSessionRegistry();
    registry.register('socket-1', principal());
    registry.clear();
    expect(registry.size).toBe(0);
    expect(registry.all()).toHaveLength(0);
  });
});

describe('parseSubscriptionPayload', () => {
  it('accepts exactly one canonical shipmentId', () => {
    expect(parseSubscriptionPayload({ shipmentId: SHIPMENT })).toEqual({
      ok: true,
      shipmentId: SHIPMENT,
    });
  });

  it.each([
    ['null', null],
    ['a string', 'abc'],
    ['an array', [SHIPMENT]],
    ['an extra key', { shipmentId: SHIPMENT, extra: 1 }],
    ['a wrong key', { id: SHIPMENT }],
    ['an empty object', {}],
    ['a non-uuid value', { shipmentId: 'not-a-uuid' }],
    ['a non-string value', { shipmentId: 42 }],
  ])('rejects %s', (_label, payload) => {
    expect(parseSubscriptionPayload(payload)).toEqual({ ok: false });
  });
});

describe('acknowledgement shapes', () => {
  it('builds the exact positive and negative shapes', () => {
    expect(positiveAck(SHIPMENT)).toEqual({ success: true, data: { shipmentId: SHIPMENT } });
    expect(negativeAck('RATE_LIMITED', 'slow down')).toEqual({
      success: false,
      error: { code: 'RATE_LIMITED', message: 'slow down' },
    });
  });

  it('exposes the exact connection error payloads', () => {
    expect(CONNECT_ERRORS.authenticationRequired).toEqual({
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Authentication required',
    });
    expect(CONNECT_ERRORS.invalidToken).toEqual({
      code: 'INVALID_TOKEN',
      message: 'Invalid access token',
    });
  });
});

describe('eventNameForKind', () => {
  it('maps every emission kind to its server event name', () => {
    expect(eventNameForKind('shipment-status')).toBe(SERVER_EVENT_NAMES.statusUpdated);
    expect(eventNameForKind('shipment-assignment')).toBe(SERVER_EVENT_NAMES.assignmentUpdated);
    expect(eventNameForKind('shipment-location')).toBe(SERVER_EVENT_NAMES.locationUpdated);
    expect(eventNameForKind('notification')).toBe(SERVER_EVENT_NAMES.notificationCreated);
  });

  it('returns null for an unknown kind', () => {
    expect(eventNameForKind('something-else')).toBeNull();
  });

  it('declares exactly four server event names', () => {
    expect(Object.values(SERVER_EVENT_NAMES)).toEqual([
      'shipment:status-updated',
      'shipment:assignment-updated',
      'shipment:location-updated',
      'notification:created',
    ]);
  });
});

describe('RealtimePostCommitDispatcher', () => {
  function harness() {
    const gateway = {
      emitToRoom: jest.fn(),
      evictRoom: jest.fn().mockResolvedValue(undefined),
    };
    const holder = { register: jest.fn() };
    const dispatcher = new RealtimePostCommitDispatcher(
      gateway as unknown as TrackingGateway,
      holder as unknown as PostCommitDispatcherHolder,
    );
    return { dispatcher, gateway, holder };
  }

  function committed(overrides: Partial<Committed<unknown>> = {}): Committed<unknown> {
    return {
      value: null,
      realtime: [],
      scopeRevocations: [],
      ...overrides,
    };
  }

  it('registers itself with the holder on init', () => {
    const h = harness();
    h.dispatcher.onModuleInit();
    expect(h.holder.register).toHaveBeenCalledWith(h.dispatcher);
  });

  it('applies scope revocations before emitting', async () => {
    const h = harness();
    const order: string[] = [];
    h.gateway.evictRoom.mockImplementation(async () => {
      order.push('evict');
    });
    h.gateway.emitToRoom.mockImplementation(() => {
      order.push('emit');
    });
    await h.dispatcher.dispatch(
      committed({
        scopeRevocations: [{ room: 'shipment:a', userId: 'user-9' }],
        realtime: [{ kind: 'shipment-status', room: 'shipment:a', payload: {} }],
      }),
    );
    expect(order).toEqual(['evict', 'emit']);
  });

  it('emits each emission in plan order with its mapped event name', async () => {
    const h = harness();
    await h.dispatcher.dispatch(
      committed({
        realtime: [
          { kind: 'shipment-status', room: 'shipment:a', payload: { a: 1 } },
          { kind: 'shipment-assignment', room: 'shipment:a', payload: { b: 2 } },
          { kind: 'notification', room: 'user:u1', payload: { c: 3 } },
        ],
      }),
    );
    expect(h.gateway.emitToRoom.mock.calls.map((call) => call[1])).toEqual([
      'shipment:status-updated',
      'shipment:assignment-updated',
      'notification:created',
    ]);
  });

  it('skips an unknown emission kind', async () => {
    const h = harness();
    await h.dispatcher.dispatch(
      committed({ realtime: [{ kind: 'mystery', room: 'shipment:a', payload: {} }] }),
    );
    expect(h.gateway.emitToRoom).not.toHaveBeenCalled();
  });

  it('absorbs a broadcast failure without throwing', async () => {
    const h = harness();
    h.gateway.emitToRoom.mockImplementation(() => {
      throw new Error('socket closed');
    });
    await expect(
      h.dispatcher.dispatch(
        committed({ realtime: [{ kind: 'shipment-status', room: 'shipment:a', payload: {} }] }),
      ),
    ).resolves.toBeUndefined();
  });

  it('absorbs a revocation failure without throwing', async () => {
    const h = harness();
    h.gateway.evictRoom.mockRejectedValue(new Error('gone'));
    await expect(
      h.dispatcher.dispatch(
        committed({ scopeRevocations: [{ room: 'shipment:a', userId: 'u1' }] }),
      ),
    ).resolves.toBeUndefined();
  });
});
