import { Injectable, Inject } from '@nestjs/common';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { toUserView, UserView } from '../auth/views/user-view';
import { UserProfileUpdateDto } from './dto/user-profile-update.dto';

/**
 * User self-service (Requirements 4.1.1–4.1.9). Reads execute zero writes;
 * updates change only the supplied mutable fields inside one transaction that
 * also appends a sanitized audit record. Immutable fields (id, email, role,
 * isActive, tokenVersion, passwordHash, lastLoginAt, createdAt) are not part of
 * the DTO allowlist and are never written here.
 */
@Injectable()
export class UserService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
  ) {}

  /** Return exactly the authenticated User_View; performs no write. */
  async getMe(userId: string): Promise<UserView> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new ApplicationError('AUTHENTICATION_REQUIRED', 'Authentication required');
    }
    return toUserView(user);
  }

  /**
   * Update only the supplied firstName/lastName/phone values, preserving every
   * omitted mutable field, and append one sanitized audit record atomically.
   */
  async updateMe(
    userId: string,
    dto: UserProfileUpdateDto,
    ctx: RequestContext,
  ): Promise<UserView> {
    const supplied: Record<string, string> = {};
    if (dto.firstName !== undefined) supplied.firstName = dto.firstName;
    if (dto.lastName !== undefined) supplied.lastName = dto.lastName;
    if (dto.phone !== undefined) supplied.phone = dto.phone;

    // An empty object is a validation failure (Requirement 4.1.3).
    if (Object.keys(supplied).length === 0) {
      throw new ApplicationError('VALIDATION_ERROR', 'No updatable field supplied', {
        details: [
          { field: 'body', message: 'at least one of firstName, lastName, or phone is required' },
        ],
      });
    }

    const committed = await this.runner.run<UserView>(async (tx) => {
      const before = await tx.user.findUnique({ where: { id: userId } });
      if (!before) {
        throw new ApplicationError('AUTHENTICATION_REQUIRED', 'Authentication required');
      }

      const updated = await tx.user.update({ where: { id: userId }, data: supplied });

      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'user.profile_update',
        entityType: 'User',
        entityId: userId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: {
          firstName: before.firstName,
          lastName: before.lastName,
          phoneChanged: supplied.phone !== undefined,
        },
        afterState: {
          firstName: updated.firstName,
          lastName: updated.lastName,
          phoneChanged: supplied.phone !== undefined,
        },
      });

      return { value: toUserView(updated), realtime: [] };
    });

    return committed.value;
  }
}
