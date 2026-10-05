import { Inject, Injectable } from '@nestjs/common';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { UUID_SOURCE } from '../common/ports/uuid.port';
import type { UuidSource } from '../common/ports/uuid.port';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { JwtService, SignedToken } from './jwt/jwt.service';
import { hashRefreshToken } from './crypto/refresh-token-hash.util';

/** A newly issued refresh token: the plaintext JWT plus its persisted row id. */
export interface IssuedRefreshToken {
  readonly plaintext: string;
  readonly recordId: string;
  readonly jti: string;
  readonly familyId: string;
  readonly signed: SignedToken;
}

/** Connection metadata recorded on each refresh-token row. */
export interface IssueContext {
  readonly createdByIp: string;
  readonly userAgent: string | null;
}

/**
 * Owns refresh-token persistence: issuing a fresh family, rotating a presented
 * token, detecting reuse, and family revocation. Every method operates inside a
 * caller-supplied transaction so the token write commits atomically with the
 * surrounding business change (Requirements 3.2.5–3.2.11).
 */
@Injectable()
export class RefreshTokenService {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(UUID_SOURCE) private readonly uuid: UuidSource,
    private readonly jwt: JwtService,
  ) {}

  /**
   * Create a brand-new refresh family with one active token for the user.
   * Persists only the SHA-256 hash; returns the one-time plaintext.
   */
  async issueNewFamily(
    tx: PrismaTransaction,
    userId: string,
    context: IssueContext,
  ): Promise<IssuedRefreshToken> {
    const familyId = this.uuid.v4();
    return this.persist(tx, userId, familyId, context);
  }

  /**
   * Rotate one active refresh token: mark the presented record revoked, create
   * one replacement in the same family, and link them. The conditional
   * updateMany on `revokedAt: null` guarantees exactly one winner under
   * concurrency (Requirements 3.2.6–3.2.8).
   *
   * Returns the replacement when this caller won the rotation, or null when the
   * presented record was already revoked by a concurrent winner.
   */
  async rotate(
    tx: PrismaTransaction,
    presentedRecordId: string,
    userId: string,
    familyId: string,
    context: IssueContext,
  ): Promise<IssuedRefreshToken | null> {
    const now = this.clock.now();
    const won = await tx.refreshToken.updateMany({
      where: { id: presentedRecordId, revokedAt: null },
      data: { revokedAt: now },
    });
    if (won.count !== 1) {
      return null;
    }
    const replacement = await this.persist(tx, userId, familyId, context);
    await tx.refreshToken.update({
      where: { id: presentedRecordId },
      data: { replacedByTokenId: replacement.recordId },
    });
    return replacement;
  }

  /**
   * Handle presentation of an already-revoked token (reuse): stamp
   * reuseDetectedAt on the presented record and revoke every still-active token
   * in the family (Requirements 3.2.9, 3.2.11). Returns the number of tokens
   * revoked by this call.
   */
  async detectReuse(
    tx: PrismaTransaction,
    presentedRecordId: string,
    familyId: string,
  ): Promise<number> {
    const now = this.clock.now();
    await tx.refreshToken.update({
      where: { id: presentedRecordId },
      data: { reuseDetectedAt: now },
    });
    const revoked = await tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    return revoked.count;
  }

  /** Revoke a single active token by id (idempotent). Returns rows changed. */
  async revokeOne(tx: PrismaTransaction, recordId: string): Promise<number> {
    const now = this.clock.now();
    const result = await tx.refreshToken.updateMany({
      where: { id: recordId, revokedAt: null },
      data: { revokedAt: now },
    });
    return result.count;
  }

  /** Revoke every active token for a user. Returns the count changed. */
  async revokeAllForUser(tx: PrismaTransaction, userId: string): Promise<number> {
    const now = this.clock.now();
    const result = await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    return result.count;
  }

  private async persist(
    tx: PrismaTransaction,
    userId: string,
    familyId: string,
    context: IssueContext,
  ): Promise<IssuedRefreshToken> {
    const jti = this.uuid.v4();
    const signed = this.jwt.signRefreshToken({ userId, jti, familyId });
    const tokenHash = hashRefreshToken(signed.token);
    const expiresAt = new Date(signed.expiresAtEpochSeconds * 1000);
    const created = await tx.refreshToken.create({
      data: {
        userId,
        familyId,
        jti,
        tokenHash,
        expiresAt,
        createdByIp: context.createdByIp.slice(0, 45),
        userAgent: context.userAgent ? context.userAgent.slice(0, 512) : null,
      },
      select: { id: true },
    });
    return { plaintext: signed.token, recordId: created.id, jti, familyId, signed };
  }
}
