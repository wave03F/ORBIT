import { Injectable } from '@nestjs/common';
import type { AuthPrincipal } from '../common/contracts/request-context';

/** A socket may hold 50 shipment rooms; the private room is excluded (8.1.12). */
export const MAX_SHIPMENT_ROOMS = 50;
/** 20 subscribe/unsubscribe operations per rolling 60 seconds (8.1.14–8.1.16). */
export const MAX_SUBSCRIPTION_OPS = 20;
export const SUBSCRIPTION_WINDOW_MS = 60_000;

export interface SocketSession {
  readonly socketId: string;
  readonly principal: AuthPrincipal;
  readonly shipmentRooms: Set<string>;
  /** Receipt times of counted subscription operations, ascending. */
  operationReceipts: number[];
  readonly expiresAtEpochSeconds: number;
}

/**
 * In-process registry of authenticated tracking sockets. Version 1 runs one API
 * process, so this needs no shared adapter; a multi-process deployment would
 * swap in a shared implementation behind the same surface.
 */
@Injectable()
export class SocketSessionRegistry {
  private readonly sessions = new Map<string, SocketSession>();
  /** Secondary index so user-scoped changes can evict quickly. */
  private readonly byUser = new Map<string, Set<string>>();

  register(socketId: string, principal: AuthPrincipal): SocketSession {
    const session: SocketSession = {
      socketId,
      principal,
      shipmentRooms: new Set<string>(),
      operationReceipts: [],
      expiresAtEpochSeconds: principal.expiresAtEpochSeconds,
    };
    this.sessions.set(socketId, session);
    const existing = this.byUser.get(principal.userId) ?? new Set<string>();
    existing.add(socketId);
    this.byUser.set(principal.userId, existing);
    return session;
  }

  get(socketId: string): SocketSession | undefined {
    return this.sessions.get(socketId);
  }

  remove(socketId: string): void {
    const session = this.sessions.get(socketId);
    if (!session) {
      return;
    }
    this.sessions.delete(socketId);
    const forUser = this.byUser.get(session.principal.userId);
    if (forUser) {
      forUser.delete(socketId);
      if (forUser.size === 0) {
        this.byUser.delete(session.principal.userId);
      }
    }
  }

  /** Every live session for one user. */
  forUser(userId: string): SocketSession[] {
    const ids = this.byUser.get(userId);
    if (!ids) {
      return [];
    }
    return [...ids].map((id) => this.sessions.get(id)).filter(isSession);
  }

  /** Every live session, for the revalidation sweep. */
  all(): SocketSession[] {
    return [...this.sessions.values()];
  }

  /**
   * Count one subscription operation against the socket's rolling window.
   * Repeated and rejected operations are counted too (Requirement 8.1.14).
   * Returns false when the socket already used its 20 operations.
   */
  admitOperation(socketId: string, nowMs: number): boolean {
    const session = this.sessions.get(socketId);
    if (!session) {
      return false;
    }
    session.operationReceipts = session.operationReceipts.filter(
      (receipt) => receipt > nowMs - SUBSCRIPTION_WINDOW_MS,
    );
    if (session.operationReceipts.length >= MAX_SUBSCRIPTION_OPS) {
      return false;
    }
    session.operationReceipts.push(nowMs);
    return true;
  }

  /** True when adding one more shipment room would exceed the cap. */
  atRoomCapacity(socketId: string, shipmentRoom: string): boolean {
    const session = this.sessions.get(socketId);
    if (!session) {
      return true;
    }
    if (session.shipmentRooms.has(shipmentRoom)) {
      return false;
    }
    return session.shipmentRooms.size >= MAX_SHIPMENT_ROOMS;
  }

  addRoom(socketId: string, shipmentRoom: string): void {
    this.sessions.get(socketId)?.shipmentRooms.add(shipmentRoom);
  }

  removeRoom(socketId: string, shipmentRoom: string): void {
    this.sessions.get(socketId)?.shipmentRooms.delete(shipmentRoom);
  }

  /** Sessions whose access token has expired at the supplied instant. */
  expiredSessions(nowEpochSeconds: number): SocketSession[] {
    return this.all().filter((session) => session.expiresAtEpochSeconds <= nowEpochSeconds);
  }

  /** Sessions of the given user that currently hold the shipment room. */
  sessionsInRoom(room: string): SocketSession[] {
    return this.all().filter((session) => session.shipmentRooms.has(room));
  }

  get size(): number {
    return this.sessions.size;
  }

  clear(): void {
    this.sessions.clear();
    this.byUser.clear();
  }
}

function isSession(value: SocketSession | undefined): value is SocketSession {
  return value !== undefined;
}

/** Private notification room for a user (Requirement 8.1.5). */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

/** Shipment room name (Requirement 8.1.8). */
export function shipmentRoom(shipmentId: string): string {
  return `shipment:${shipmentId}`;
}
