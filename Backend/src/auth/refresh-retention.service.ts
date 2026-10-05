import { Inject, Injectable } from '@nestjs/common';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';

/** Retention threshold: 30 days (Requirement 3.2.16). */
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Deletes refresh-token rows that are safely past retention: a revoked row at
 * least 30 days after `revokedAt`, or an unrevoked expired row at least 30 days
 * after `expiresAt`. Only leaf rows (nothing points at them via
 * `replacedByTokenId`) are deleted so the replacement chain stays referentially
 * intact. One sanitized maintenance Audit_Record records the deleted count
 * (Requirement 3.2.16).
 */
@Injectable()
export class RefreshRetentionService {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    private readonly audit: AuditWriter,
  ) {}

  async runRetention(): Promise<{ deletedCount: number }> {
    const cutoff = new Date(this.clock.now().getTime() - RETENTION_MS);
    const committed = await this.runner.run<{ deletedCount: number }>(async (tx) => {
      // Candidate eligible rows: revoked long ago, or expired-and-unrevoked
      // long ago. Exclude any row still referenced as a replacement target so
      // the chain remains leaf-safe.
      const eligible = await tx.refreshToken.findMany({
        where: {
          OR: [{ revokedAt: { lte: cutoff } }, { revokedAt: null, expiresAt: { lte: cutoff } }],
          replaces: { none: {} },
        },
        select: { id: true },
      });
      const ids = eligible.map((r) => r.id);
      let deletedCount = 0;
      if (ids.length > 0) {
        const result = await tx.refreshToken.deleteMany({ where: { id: { in: ids } } });
        deletedCount = result.count;
      }
      await this.audit.append(tx, {
        actorUserId: null,
        action: 'auth.refresh_retention',
        entityType: 'RefreshToken',
        entityId: 'retention',
        requestId: 'system-retention',
        ipAddress: 'system',
        userAgent: null,
        afterState: { deletedCount },
      });
      return { value: { deletedCount }, realtime: [] };
    });
    return committed.value;
  }
}
