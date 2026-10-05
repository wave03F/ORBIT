import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext, Role } from '../common/contracts/request-context';
import { PaginatedResult } from '../common/contracts/envelope';
import { buildPaginationMeta } from '../common/pagination/pagination.util';
import { resolveListQuery } from '../common/dto/list-query.dto';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { RealtimeEmission, TransactionRunner } from '../common/contracts/transaction';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import {
  NotificationWriter,
  selectManualEventRecipients,
} from '../notifications/notification.writer';
import { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import { TERMINAL_STATUSES } from '../shipments/policies/lifecycle.policy';
import type { ShipmentStatusValue } from '../shipments/policies/lifecycle.policy';
import { EventSequenceWriter } from './event-sequence.writer';
import { EventListQueryDto, ManualEventRequestDto } from './dto/event.dto';

/** Accepted occurrence window: 24 hours before through 5 minutes after receipt. */
const OCCURRED_MIN_OFFSET_MS = 24 * 60 * 60 * 1000;
const OCCURRED_MAX_OFFSET_MS = 5 * 60 * 1000;

export interface DeliveryEventView {
  readonly id: string;
  readonly shipmentId: string;
  readonly sequence: number;
  readonly type: string;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly description: string;
  readonly reasonCode: string | null;
  readonly locationText: string | null;
  readonly visibility: string;
  readonly actorUserId: string | null;
  readonly occurredAt: string;
  readonly createdAt: string;
}

interface EventRow {
  id: string;
  shipmentId: string;
  sequence: number;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  description: string;
  reasonCode: string | null;
  locationText: string | null;
  visibility: string;
  actorUserId: string | null;
  occurredAt: Date;
  createdAt: Date;
}

function toEventView(row: EventRow): DeliveryEventView {
  return {
    id: row.id,
    shipmentId: row.shipmentId,
    sequence: row.sequence,
    type: row.type,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    description: row.description,
    reasonCode: row.reasonCode,
    locationText: row.locationText,
    visibility: row.visibility,
    actorUserId: row.actorUserId,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Delivery events (Requirement 6.1). Manual events are append-only NOTE or
 * EXCEPTION records from an ADMIN on a non-terminal shipment or from the courier
 * named by the active assignment. A manual EXCEPTION also creates the exact
 * notification set in the same transaction; a NOTE creates none.
 */
@Injectable()
export class EventService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly events: EventSequenceWriter,
    private readonly notifications: NotificationWriter,
    private readonly scope: ShipmentScopeResolver,
  ) {}

  /** Append one manual event (Requirements 6.1.1–6.1.12). */
  async appendManual(
    shipmentId: string,
    dto: ManualEventRequestDto,
    ctx: RequestContext,
    userId: string,
    role: Role,
  ): Promise<DeliveryEventView> {
    // A CUSTOMER is denied at the endpoint level before any query (6.1.2).
    if (role === 'CUSTOMER') {
      throw new ApplicationError('FORBIDDEN', 'Operation not permitted');
    }

    const facts = await this.scope.factsFor(shipmentId, userId, role);
    if (!facts.exists) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }
    // A courier must be named by the shipment's active assignment (6.1.3).
    if (role === 'COURIER' && !facts.hasActiveAssignment) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    const receivedAt = this.clock.now();
    const occurredAt = this.resolveOccurredAt(dto.occurredAt, receivedAt);

    const committed = await this.runner.run<DeliveryEventView>(async (tx) => {
      const shipment = await tx.shipment.findUnique({
        where: { id: shipmentId },
        select: {
          id: true,
          status: true,
          trackingNumber: true,
          customer: { select: { userId: true } },
        },
      });
      if (!shipment) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
      }
      // A terminal shipment accepts no manual event (Requirement 6.1.4).
      if (TERMINAL_STATUSES.includes(shipment.status as ShipmentStatusValue)) {
        throw new ApplicationError('INVALID_TRANSITION', 'Shipment is in a terminal status');
      }

      await this.events.lock(tx, shipmentId);
      const appended = await this.events.append(tx, {
        shipmentId,
        type: dto.type,
        fromStatus: null,
        toStatus: null,
        description: dto.description,
        locationText: dto.locationText ?? null,
        visibility: dto.visibility,
        actorUserId: userId,
        occurredAt,
      });

      // A manual EXCEPTION notifies the owner and every active ADMIN (6.2.7).
      const activeAdmins =
        dto.type === 'EXCEPTION'
          ? await tx.user.findMany({
              where: { role: 'ADMIN', isActive: true },
              select: { id: true },
            })
          : [];
      const recipients = selectManualEventRecipients(
        {
          ownerUserId: shipment.customer.userId,
          previousCourierUserId: null,
          newCourierUserId: null,
          initiatorUserId: userId,
          activeAdminUserIds: activeAdmins.map((admin) => admin.id),
        },
        dto.type,
      );
      const persisted = await this.notifications.persist(tx, {
        shipmentId,
        deliveryEventId: appended.id,
        recipients,
        content: () => ({
          title: 'Delivery exception',
          body: `Shipment ${shipment.trackingNumber} reported a delivery exception.`,
        }),
      });

      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'shipment.manual_event',
        entityType: 'DeliveryEvent',
        entityId: appended.id,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: {
          type: dto.type,
          visibility: dto.visibility,
          sequence: appended.sequence,
        },
      });

      const row = await tx.deliveryEvent.findUniqueOrThrow({ where: { id: appended.id } });

      const emissions: RealtimeEmission[] = persisted.map((notification) => ({
        kind: 'notification' as const,
        room: `user:${notification.userId}`,
        payload: {
          id: notification.id,
          type: notification.type,
          title: notification.title,
          body: notification.body,
          shipmentId: notification.shipmentId,
          readAt: notification.readAt ? notification.readAt.toISOString() : null,
          createdAt: notification.createdAt.toISOString(),
        },
      }));

      return { value: toEventView(row), realtime: emissions };
    });

    return committed.value;
  }

  /** Scoped paginated event collection (Requirements 6.1.17–6.1.23). */
  async list(
    shipmentId: string,
    query: EventListQueryDto,
    userId: string,
    role: Role,
  ): Promise<PaginatedResult<DeliveryEventView>> {
    const occurredFrom = parseInstant(query.occurredFrom, 'occurredFrom');
    const occurredTo = parseInstant(query.occurredTo, 'occurredTo');
    if (occurredFrom && occurredTo && occurredFrom.getTime() > occurredTo.getTime()) {
      throw new ApplicationError('VALIDATION_ERROR', 'Invalid date range', {
        details: [{ field: 'occurredFrom', message: 'must not be later than occurredTo' }],
      });
    }

    const facts = await this.scope.factsFor(shipmentId, userId, role);
    this.scope.assertReadable(facts, role);
    const includeInternal = this.scope.canSeeInternalEvents(facts, role);

    const { page, limit, sortOrder, skip, take } = resolveListQuery(query);
    const sortBy = query.sortBy ?? 'sequence';

    const where: Prisma.DeliveryEventWhereInput = { shipmentId };
    if (!includeInternal) {
      where.visibility = 'PUBLIC';
    } else if (query.visibility) {
      where.visibility = query.visibility;
    }
    if (query.type) {
      where.type = query.type;
    }
    if (occurredFrom || occurredTo) {
      where.occurredAt = {
        ...(occurredFrom ? { gte: occurredFrom } : {}),
        ...(occurredTo ? { lte: occurredTo } : {}),
      };
    }

    // Equal occurredAt values break by sequence in the same direction (6.1.21).
    const orderBy: Prisma.DeliveryEventOrderByWithRelationInput[] =
      sortBy === 'occurredAt'
        ? [{ occurredAt: sortOrder }, { sequence: sortOrder }]
        : [{ sequence: sortOrder }];

    const [total, rows] = await Promise.all([
      this.prisma.deliveryEvent.count({ where }),
      this.prisma.deliveryEvent.findMany({ where, orderBy, skip, take }),
    ]);

    return new PaginatedResult(rows.map(toEventView), buildPaginationMeta(page, limit, total));
  }

  /**
   * Resolve the accepted occurrence time. An omitted value becomes server
   * receipt time; a supplied value must lie inside the inclusive window
   * (Requirements 6.1.6–6.1.8).
   */
  private resolveOccurredAt(supplied: string | undefined, receivedAt: Date): Date {
    if (supplied === undefined) {
      return receivedAt;
    }
    const parsed = new Date(supplied);
    if (Number.isNaN(parsed.getTime())) {
      throw new ApplicationError('VALIDATION_ERROR', 'Invalid occurrence time', {
        details: [{ field: 'occurredAt', message: 'must be an RFC 3339 timestamp' }],
      });
    }
    const earliest = receivedAt.getTime() - OCCURRED_MIN_OFFSET_MS;
    const latest = receivedAt.getTime() + OCCURRED_MAX_OFFSET_MS;
    if (parsed.getTime() < earliest || parsed.getTime() > latest) {
      throw new ApplicationError('VALIDATION_ERROR', 'Occurrence time is outside the window', {
        details: [
          {
            field: 'occurredAt',
            message: 'must be within 24 hours before and 5 minutes after receipt',
          },
        ],
      });
    }
    return parsed;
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

export { OCCURRED_MIN_OFFSET_MS, OCCURRED_MAX_OFFSET_MS, toEventView };
