import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import type { AuthPrincipal, Role } from '../common/contracts/request-context';
import { ShutdownRegistry } from '../common/shutdown/shutdown-registry';
import { PrismaService } from '../persistence/prisma.service';
import { JwtService } from '../auth/jwt/jwt.service';
import { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import { SocketSessionRegistry, shipmentRoom, userRoom } from './socket-session.registry';
import {
  CONNECT_ERRORS,
  negativeAck,
  parseSubscriptionPayload,
  positiveAck,
  SubscriptionAck,
} from './subscription.contract';

/** The revalidation sweep interval (design section 14). */
const SWEEP_INTERVAL_MS = 15_000;

/** A Socket.IO error carrying the exact `data` payload clients receive. */
class HandshakeError extends Error {
  readonly data: { code: string; message: string };
  constructor(payload: { code: string; message: string }) {
    super(payload.message);
    this.data = payload;
  }
}

/**
 * Authenticated tracking namespace (Requirement 8.1–8.2). `/tracking` is the
 * only Socket.IO namespace, the access token is read only from
 * `handshake.auth.accessToken`, and no business mutation is accepted over the
 * socket.
 */
@Injectable()
@WebSocketGateway({ namespace: '/tracking' })
export class TrackingGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  @WebSocketServer()
  server!: Namespace;

  private readonly logger = new Logger(TrackingGateway.name);
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly sessions: SocketSessionRegistry,
    private readonly scope: ShipmentScopeResolver,
    private readonly shutdown: ShutdownRegistry,
  ) {}

  onModuleInit(): void {
    // Detect inactive users and token-version changes within 30 seconds.
    this.sweepTimer = this.shutdown.registerInterval(() => {
      void this.revalidate();
    }, SWEEP_INTERVAL_MS);
    this.shutdown.onCleanup(() => {
      this.disconnectAll();
    });
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) {
      this.shutdown.clear(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.sessions.clear();
  }

  /**
   * Install the handshake middleware. Rejecting during the handshake (rather
   * than after connection) is what delivers the exact `connect_error.data`
   * payload to the client (Requirements 8.1.3–8.1.4).
   */
  afterInit(server: Namespace): void {
    server.use((socket, next) => {
      void this.authenticate(socket)
        .then((principal) => {
          (socket.data as { principal?: AuthPrincipal }).principal = principal;
          next();
        })
        .catch((error: unknown) => {
          const payload =
            error instanceof HandshakeError ? error.data : CONNECT_ERRORS.invalidToken;
          const rejection = new Error(payload.message) as Error & {
            data: { code: string; message: string };
          };
          rejection.data = payload;
          next(rejection);
        });
    });
  }

  /** Register the authenticated session and join the private notification room. */
  async handleConnection(socket: Socket): Promise<void> {
    const principal = (socket.data as { principal?: AuthPrincipal }).principal;
    if (!principal) {
      socket.disconnect(true);
      return;
    }
    this.sessions.register(socket.id, principal);
    // The private room is joined before any subscription work (8.1.5).
    await socket.join(userRoom(principal.userId));
    this.scheduleExpiryDisconnect(socket, principal);
  }

  handleDisconnect(socket: Socket): void {
    this.sessions.remove(socket.id);
  }

  @SubscribeMessage('tracking:subscribe')
  async subscribe(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: unknown,
  ): Promise<SubscriptionAck> {
    const session = this.sessions.get(socket.id);
    if (!session) {
      return negativeAck('AUTHENTICATION_REQUIRED', 'Authentication required');
    }
    // Every received operation counts, including rejected and repeated ones.
    if (!this.sessions.admitOperation(socket.id, this.clock.now().getTime())) {
      return negativeAck('RATE_LIMITED', 'Too many subscription operations');
    }

    const parsed = parseSubscriptionPayload(payload);
    if (!parsed.ok) {
      return negativeAck('VALIDATION_ERROR', 'Invalid subscription payload');
    }
    const room = shipmentRoom(parsed.shipmentId);

    // A repeat of an authorized subscription keeps one membership (8.1.10).
    if (session.shipmentRooms.has(room)) {
      return positiveAck(parsed.shipmentId);
    }
    if (this.sessions.atRoomCapacity(socket.id, room)) {
      return negativeAck('RATE_LIMITED', 'Shipment room limit reached');
    }

    const allowed = await this.inRoomScope(
      parsed.shipmentId,
      session.principal.userId,
      session.principal.role,
    );
    if (!allowed) {
      return negativeAck('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    await socket.join(room);
    this.sessions.addRoom(socket.id, room);
    return positiveAck(parsed.shipmentId);
  }

  @SubscribeMessage('tracking:unsubscribe')
  async unsubscribe(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: unknown,
  ): Promise<SubscriptionAck> {
    const session = this.sessions.get(socket.id);
    if (!session) {
      return negativeAck('AUTHENTICATION_REQUIRED', 'Authentication required');
    }
    if (!this.sessions.admitOperation(socket.id, this.clock.now().getTime())) {
      return negativeAck('RATE_LIMITED', 'Too many subscription operations');
    }
    const parsed = parseSubscriptionPayload(payload);
    if (!parsed.ok) {
      return negativeAck('VALIDATION_ERROR', 'Invalid subscription payload');
    }
    const room = shipmentRoom(parsed.shipmentId);
    // Succeeds whether or not the room was present (8.1.11).
    if (session.shipmentRooms.has(room)) {
      await socket.leave(room);
      this.sessions.removeRoom(socket.id, room);
    }
    return positiveAck(parsed.shipmentId);
  }

  /** Broadcast one allowlisted payload to a room (post-commit only). */
  emitToRoom(room: string, event: string, payload: unknown): void {
    if (!this.server) {
      return;
    }
    this.server.to(room).emit(event, payload);
  }

  /**
   * Remove any socket that lost shipment-room scope, before a later broadcast
   * (Requirement 8.1.19).
   */
  async evictRoom(room: string, userIds: readonly string[]): Promise<void> {
    const targets = new Set(userIds);
    for (const session of this.sessions.sessionsInRoom(room)) {
      if (!targets.has(session.principal.userId)) {
        continue;
      }
      const socket = this.server?.sockets?.get(session.socketId);
      if (socket) {
        await socket.leave(room);
      }
      this.sessions.removeRoom(session.socketId, room);
    }
  }

  /** Disconnect every socket of one user and drop all memberships. */
  disconnectUser(userId: string): void {
    for (const session of this.sessions.forUser(userId)) {
      this.disconnectSocket(session.socketId);
    }
  }

  /**
   * Revalidation sweep: disconnect sockets whose token expired, whose user
   * became inactive, or whose token version changed (8.1.17–8.1.18).
   */
  async revalidate(): Promise<void> {
    const sessions = this.sessions.all();
    if (sessions.length === 0) {
      return;
    }
    const nowSeconds = Math.floor(this.clock.now().getTime() / 1000);

    for (const session of sessions) {
      if (session.expiresAtEpochSeconds <= nowSeconds) {
        this.disconnectSocket(session.socketId);
      }
    }

    const remaining = this.sessions.all();
    if (remaining.length === 0) {
      return;
    }
    const userIds = [...new Set(remaining.map((s) => s.principal.userId))];
    try {
      const users = await this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, isActive: true, tokenVersion: true },
      });
      const byId = new Map(users.map((user) => [user.id, user]));
      for (const session of remaining) {
        const user = byId.get(session.principal.userId);
        if (!user || !user.isActive || user.tokenVersion !== session.principal.tokenVersion) {
          this.disconnectSocket(session.socketId);
        }
      }
    } catch (error) {
      this.logger.warn(`Socket revalidation sweep failed: ${(error as Error).message}`);
    }
  }

  private disconnectAll(): void {
    for (const session of this.sessions.all()) {
      this.disconnectSocket(session.socketId);
    }
  }

  private disconnectSocket(socketId: string): void {
    const socket = this.server?.sockets?.get(socketId);
    if (socket) {
      socket.disconnect(true);
    }
    this.sessions.remove(socketId);
  }

  /**
   * Schedule a disconnection no later than 30 seconds after token expiry
   * (Requirement 8.1.17). The sweep is the backstop; this timer is the primary.
   */
  private scheduleExpiryDisconnect(socket: Socket, principal: AuthPrincipal): void {
    const nowMs = this.clock.now().getTime();
    const expiryMs = principal.expiresAtEpochSeconds * 1000;
    const delay = Math.max(0, expiryMs - nowMs);
    const timer = this.shutdown.registerTimeout(() => {
      this.disconnectSocket(socket.id);
    }, delay);
    socket.on('disconnect', () => this.shutdown.clear(timer));
  }

  /** Read the access token only from `handshake.auth.accessToken` (8.1.2). */
  private async authenticate(socket: Socket): Promise<AuthPrincipal> {
    const auth = socket.handshake.auth as { accessToken?: unknown } | undefined;
    const token = auth?.accessToken;
    if (typeof token !== 'string' || token.length === 0) {
      throw new HandshakeError(CONNECT_ERRORS.authenticationRequired);
    }
    const claims = this.jwt.verifyAccessToken(token);
    if (!claims) {
      throw new HandshakeError(CONNECT_ERRORS.invalidToken);
    }
    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, role: true, isActive: true, tokenVersion: true },
    });
    if (
      !user ||
      !user.isActive ||
      user.role !== claims.role ||
      user.tokenVersion !== claims.tokenVersion
    ) {
      throw new HandshakeError(CONNECT_ERRORS.invalidToken);
    }
    return {
      userId: user.id,
      role: user.role as Role,
      tokenVersion: user.tokenVersion,
      accessJti: claims.jti,
      expiresAtEpochSeconds: claims.exp,
    };
  }

  /** Owner, the active-assignment courier, or ADMIN may join (8.1.8–8.1.9). */
  private async inRoomScope(shipmentId: string, userId: string, role: Role): Promise<boolean> {
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    if (!facts.exists) {
      return false;
    }
    if (role === 'ADMIN') {
      return true;
    }
    if (role === 'CUSTOMER') {
      return facts.isOwner;
    }
    return facts.hasActiveAssignment;
  }
}

export { SWEEP_INTERVAL_MS };
