import { Inject, Injectable } from '@nestjs/common';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { PASSWORD_HASHER } from './crypto/password-hasher.port';
import type { PasswordHasher } from './crypto/password-hasher.port';
import { RefreshTokenService } from './refresh-token.service';
import { PasswordChangeRequestDto } from './dto/password-change-request.dto';

/**
 * Concurrency-safe password change (Requirements 3.1.14–3.1.18). The current
 * password is verified inside the transaction after locking the user row, so
 * two overlapping requests with the same current password commit at most one
 * change: the loser re-reads the already-replaced hash and fails comparison.
 */
@Injectable()
export class PasswordService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly refreshTokens: RefreshTokenService,
    private readonly audit: AuditWriter,
  ) {}

  async changePassword(
    userId: string,
    dto: PasswordChangeRequestDto,
    ctx: RequestContext,
  ): Promise<{ passwordChanged: true }> {
    // New must differ from current (Requirement 3.1.17); checked before any
    // hashing or write so the response is a plain validation error.
    if (dto.newPassword === dto.currentPassword) {
      throw new ApplicationError('VALIDATION_ERROR', 'New password must differ from current', {
        details: [{ field: 'newPassword', message: 'must differ from the current password' }],
      });
    }

    const newHash = await this.hasher.hash(dto.newPassword);

    await this.runner.run<null>(async (tx) => {
      // Lock the user row so overlapping requests serialize (Requirement 3.1.18).
      const locked = await tx.$queryRaw<Array<{ password_hash: string }>>`
        SELECT password_hash FROM users WHERE id = ${userId}::uuid FOR UPDATE
      `;
      const current = locked[0];
      if (!current) {
        throw new ApplicationError('AUTHENTICATION_REQUIRED', 'Authentication required');
      }

      const matches = await this.hasher.verify(dto.currentPassword, current.password_hash);
      if (!matches) {
        throw new ApplicationError('INVALID_CREDENTIALS', 'Current password is incorrect');
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: newHash,
          tokenVersion: { increment: 1 },
        },
      });
      await this.refreshTokens.revokeAllForUser(tx, userId);
      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'auth.password_change',
        entityType: 'User',
        entityId: userId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { passwordChanged: true },
      });
      return { value: null, realtime: [] };
    });

    return { passwordChanged: true };
  }
}
