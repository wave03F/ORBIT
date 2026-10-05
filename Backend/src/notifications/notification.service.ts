import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { PaginatedResult } from '../common/contracts/envelope';
import { buildPaginationMeta } from '../common/pagination/pagination.util';
import { resolveListQuery } from '../common/dto/list-query.dto';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { NotificationListQueryDto } from './dto/notification.dto';

/** Notification_View: exactly these keys (glossary). */
export interface NotificationView {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly body: string;
  readonly shipmentId: string | null;
  readonly readAt: string | null;
  readonly createdAt: string;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  shipmentId: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export function toNotificationView(row: NotificationRow): NotificationView {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    shipmentId: row.shipmentId,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

const VIEW_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  shipmentId: true,
  readAt: true,
  createdAt: true,
} as const;

/**
 * Authenticated in-application notification reads and read-state changes
 * (Requirements 6.2.12–6.2.26). Every query is scoped to the authenticated
 * user; `readAt` only ever moves from null to a single server receipt time.
 */
@Injectable()
export class NotificationService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
  ) {}

  /** Own paginated collection with intersected filters (6.2.12–6.2.15). */
  async list(
    userId: string,
    query: NotificationListQueryDto,
  ): Promise<PaginatedResult<NotificationView>> {
    const createdFrom = parseInstant(query.createdFrom, 'createdFrom');
    const createdTo = parseInstant(query.createdTo, 'createdTo');
    if (createdFrom && createdTo && createdFrom.getTime() > createdTo.getTime()) {
      throw new ApplicationError('VALIDATION_ERROR', 'Invalid date range', {
        details: [{ field: 'createdFrom', message: 'must not be later than createdTo' }],
      });
    }

    const { page, limit, sortOrder, skip, take } = resolveListQuery(query);
    const sortBy = query.sortBy ?? 'createdAt';

    const where: Prisma.NotificationWhereInput = { userId };
    if (query.unread === true) {
      where.readAt = null;
    } else if (query.unread === false) {
      where.readAt = { not: null };
    }
    if (query.type) {
      where.type = query.type;
    }
    if (createdFrom || createdTo) {
      where.createdAt = {
        ...(createdFrom ? { gte: createdFrom } : {}),
        ...(createdTo ? { lte: createdTo } : {}),
      };
    }

    const orderBy: Prisma.NotificationOrderByWithRelationInput[] = [
      { [sortBy]: sortOrder } as Prisma.NotificationOrderByWithRelationInput,
      { id: sortOrder },
    ];

    const [total, rows] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({ where, orderBy, skip, take, select: VIEW_SELECT }),
    ]);

    return new PaginatedResult(
      rows.map(toNotificationView),
      buildPaginationMeta(page, limit, total),
    );
  }

  /** Unread count for the authenticated user; performs no write (6.2.16–6.2.17). */
  async unreadCount(userId: string): Promise<{ count: number }> {
    const count = await this.prisma.notification.count({ where: { userId, readAt: null } });
    return { count };
  }

  /**
   * Mark one owned notification read. An already-read notification preserves
   * its original timestamp and performs zero writes (6.2.18–6.2.19, 6.2.26).
   */
  async markRead(userId: string, notificationId: string): Promise<NotificationView> {
    const existing = await this.prisma.notification.findUnique({
      where: { id: notificationId },
      select: { ...VIEW_SELECT, userId: true },
    });
    // Another user's notification is indistinguishable from absence (6.2.21).
    if (!existing || existing.userId !== userId) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Notification not found');
    }
    if (existing.readAt !== null) {
      return toNotificationView(existing);
    }

    const committed = await this.runner.run<NotificationView>(async (tx) => {
      const readAt = this.clock.now();
      // Conditional update so concurrent readers persist exactly one change.
      const changed = await tx.notification.updateMany({
        where: { id: notificationId, userId, readAt: null },
        data: { readAt },
      });
      const row = await tx.notification.findUniqueOrThrow({
        where: { id: notificationId },
        select: VIEW_SELECT,
      });
      void changed;
      return { value: toNotificationView(row), realtime: [] };
    });

    return committed.value;
  }

  /**
   * Mark every unread owned notification read at one common receipt time. With
   * zero unread notifications this performs no write (6.2.22–6.2.23).
   */
  async markAllRead(userId: string): Promise<{ updatedCount: number }> {
    const unread = await this.prisma.notification.count({ where: { userId, readAt: null } });
    if (unread === 0) {
      return { updatedCount: 0 };
    }

    const committed = await this.runner.run<{ updatedCount: number }>(async (tx) => {
      const readAt = this.clock.now();
      const result = await tx.notification.updateMany({
        where: { userId, readAt: null },
        data: { readAt },
      });
      return { value: { updatedCount: result.count }, realtime: [] };
    });

    return committed.value;
  }
}

function parseInstant(value: string | undefined, field: string): Date | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApplicationError('VALIDATION_ERROR', 'Invalid timestamp', {
      details: [{ field, message: 'must be an RFC 3339 timestamp' }],
    });
  }
  return parsed;
}
