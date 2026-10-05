import { Inject, Injectable } from '@nestjs/common';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { RefreshTokenService } from '../auth/refresh-token.service';
import { toUserView, UserView } from '../auth/views/user-view';
import { UserStatusDto } from '../couriers/dto/courier.dto';

/** Statuses during which a courier must not be deactivated (Requirement 4.3.22). */
const ACTIVE_DELIVERY_STATUSES = ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] as const;

/** Global advisory-lock key guarding the last-active-ADMIN invariant (9.1.15). */
const ACTIVE_ADMIN_LOCK_KEY = 7101;

/**
 * Administrative user activation and deactivation (Requirements 4.3.16–4.3.22).
 * Deactivation increments token version once, revokes every active refresh
 * token, and appends one sanitized audit record atomically. Reactivation
 * preserves token version and refresh history. Submitting the persisted value
 * is a zero-write success.
 */
@Injectable()
export class AdminUserService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    private readonly prisma: PrismaService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly audit: AuditWriter,
  ) {}

  async setStatus(
    userId: string,
    dto: UserStatusDto,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<UserView> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'User not found');
    }

    // Submitting the persisted value changes nothing (Requirement 4.3.21).
    if (user.isActive === dto.isActive) {
      return toUserView(user);
    }

    if (dto.isActive) {
      return this.activate(userId, ctx, actorUserId);
    }
    return this.deactivate(userId, ctx, actorUserId);
  }

  /** Reactivation preserves token version and refresh-token history (4.3.20). */
  private async activate(
    userId: string,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<UserView> {
    const committed = await this.runner.run<UserView>(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: { isActive: true },
      });
      await this.audit.append(tx, {
        actorUserId,
        action: 'admin.user_activate',
        entityType: 'User',
        entityId: userId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { isActive: false },
        afterState: { isActive: true, tokenVersionPreserved: true },
      });
      return { value: toUserView(updated), realtime: [] };
    });
    return committed.value;
  }

  /**
   * Deactivation. A courier assigned to a shipment in an active delivery status
   * is rejected with ASSIGNMENT_CONFLICT before any mutation (4.3.22), and the
   * last active ADMIN can never be deactivated (9.1.14–9.1.16).
   */
  private async deactivate(
    userId: string,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<UserView> {
    try {
      return await this.runDeactivation(userId, ctx, actorUserId);
    } catch (error) {
      if (error instanceof LastActiveAdminError) {
        await this.recordDenial(userId, 'LAST_ACTIVE_ADMIN', ctx, actorUserId);
        throw new ApplicationError(
          'ASSIGNMENT_CONFLICT',
          'At least one active administrator must remain',
        );
      }
      if (error instanceof ActiveDeliveryError) {
        await this.recordDenial(userId, 'ACTIVE_DELIVERY', ctx, actorUserId);
        throw new ApplicationError(
          'ASSIGNMENT_CONFLICT',
          'Courier has an active delivery assignment',
        );
      }
      throw error;
    }
  }

  private async runDeactivation(
    userId: string,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<UserView> {
    const committed = await this.runner.run<UserView>(async (tx) => {
      // Lock the target row so overlapping status changes serialize.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;

      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, isActive: true },
      });
      if (!target) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'User not found');
      }

      // Deactivating an ADMIN requires at least one other active ADMIN. A
      // global advisory lock serializes concurrent attempts so exactly n-1 of
      // n requests can commit (Requirement 9.1.15).
      if (target.role === 'ADMIN' && target.isActive) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ACTIVE_ADMIN_LOCK_KEY}::int)`;
        const activeAdmins = await tx.user.count({
          where: { role: 'ADMIN', isActive: true },
        });
        if (activeAdmins <= 1) {
          // The denial audit is written in its own transaction below, because
          // this transaction rolls back (Requirement 9.1.14).
          throw new LastActiveAdminError();
        }
      }

      const courier = await tx.courier.findUnique({ where: { userId } });
      if (courier) {
        const blocking = await tx.assignment.count({
          where: {
            courierId: courier.id,
            endedAt: null,
            shipment: { status: { in: [...ACTIVE_DELIVERY_STATUSES] } },
          },
        });
        if (blocking > 0) {
          // Denial audit is written in its own transaction below (4.3.22).
          throw new ActiveDeliveryError();
        }
      }

      const updated = await tx.user.update({
        where: { id: userId },
        data: { isActive: false, tokenVersion: { increment: 1 } },
      });
      const revoked = await this.refreshTokens.revokeAllForUser(tx, userId);
      await this.audit.append(tx, {
        actorUserId,
        action: 'admin.user_deactivate',
        entityType: 'User',
        entityId: userId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { isActive: true },
        afterState: { isActive: false, sessionsRevoked: revoked },
      });
      return { value: toUserView(updated), realtime: [] };
    });
    return committed.value;
  }

  /**
   * Persist one sanitized denial audit in its own transaction. The deactivation
   * transaction rolls back, so the denial record must be written separately to
   * survive (Requirements 4.3.22, 9.1.14).
   */
  private async recordDenial(
    userId: string,
    reason: string,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<void> {
    await this.runner.run<null>(async (tx) => {
      await this.audit.append(tx, {
        actorUserId,
        action: 'admin.user_deactivate_denied',
        entityType: 'User',
        entityId: userId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { outcome: 'denied', reason },
      });
      return { value: null, realtime: [] };
    });
  }
}

/** Sentinel for the last-active-ADMIN denial (audited outside the rollback). */
class LastActiveAdminError extends Error {}
/** Sentinel for the active-delivery courier denial. */
class ActiveDeliveryError extends Error {}

export { ACTIVE_DELIVERY_STATUSES };
