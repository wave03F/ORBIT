import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { redact } from '../common/redaction/redact';

/** Fields required to append one sanitized Audit_Record (Requirement 3.3.21). */
export interface AuditCommand {
  readonly actorUserId: string | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly requestId: string;
  readonly ipAddress: string;
  readonly userAgent: string | null;
  readonly beforeState?: unknown;
  readonly afterState?: unknown;
}

/**
 * Appends a single sanitized Audit_Record inside the caller's transaction.
 * Every before/after payload passes through {@link redact} so no password,
 * token, secret, complete address, exact coordinate, full phone, or full email
 * is persisted (Requirements 3.3.21, 6.3.3–6.3.5). Writing inside the active
 * transaction keeps the audit atomic with the business change.
 */
@Injectable()
export class AuditWriter {
  async append(tx: PrismaTransaction, command: AuditCommand): Promise<void> {
    await tx.audit.create({
      data: {
        actorUserId: command.actorUserId,
        action: command.action,
        entityType: command.entityType,
        entityId: command.entityId,
        requestId: command.requestId,
        ipAddress: command.ipAddress,
        userAgent: command.userAgent,
        beforeState: toJson(command.beforeState),
        afterState: toJson(command.afterState),
      },
    });
  }
}

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (value === undefined || value === null) {
    return Prisma.JsonNull;
  }
  return redact(value) as Prisma.InputJsonValue;
}
