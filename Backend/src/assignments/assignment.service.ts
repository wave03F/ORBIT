import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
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
import { EventSequenceWriter } from '../events/event-sequence.writer';
import {
  NotificationWriter,
  selectAssignmentRecipients,
  selectReassignmentRecipients,
} from '../notifications/notification.writer';
import { toUserView, UserView, toCourierView, CourierView } from '../auth/views/user-view';
import {
  ShipmentDetailView,
  ShipmentSummaryView,
  toAssignedCourierView,
  toShipmentDetailView,
  toShipmentSummaryView,
} from '../shipments/views/shipment-views';
import {
  AssignRequestDto,
  CourierAssignmentQueryDto,
  ReassignRequestDto,
} from './dto/assignment.dto';

const SHIPMENT_DETAIL_INCLUDE = {
  addresses: true,
  currentCourier: { include: { user: true } },
} as const;

export interface AssignmentHistoryItem {
  readonly id: string;
  readonly courier: CourierView;
  readonly assignedBy: UserView;
  readonly endedBy: UserView | null;
  readonly assignedAt: string;
  readonly endedAt: string | null;
  readonly endReason: string | null;
  readonly createdAt: string;
}

/**
 * Assignment and reassignment (Requirement 7.1). Both operations are ADMIN-only,
 * evaluate version before any state/eligibility check, and commit the
 * assignment rows, shipment change, event, notifications, and audit in one
 * transaction. Courier availability is never modified here.
 */
@Injectable()
export class AssignmentService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly events: EventSequenceWriter,
    private readonly notifications: NotificationWriter,
  ) {}

  /** Assign an eligible courier to a CONFIRMED shipment (7.1.9–7.1.11). */
  async assign(
    shipmentId: string,
    dto: AssignRequestDto,
    ctx: RequestContext,
    adminUserId: string,
  ): Promise<ShipmentDetailView> {
    const committed = await this.runner.run<{
      view: ShipmentDetailView;
      emissions: RealtimeEmission[];
    }>(async (tx) => {
      const shipment = await this.loadShipment(tx, shipmentId);
      // Version is evaluated before status, active-assignment, target-courier,
      // and eligibility checks (Requirement 7.1.7).
      if (shipment.version !== dto.version) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      const courier = await this.loadEligibleCourier(tx, dto.courierId);
      if (shipment.status !== 'CONFIRMED') {
        throw assignmentConflict('Shipment is not awaiting assignment');
      }
      const existingActive = await tx.assignment.count({
        where: { shipmentId, endedAt: null },
      });
      if (existingActive > 0) {
        throw assignmentConflict('Shipment already has an active assignment');
      }
      if (!courier.eligible) {
        throw assignmentConflict('Courier is not eligible for assignment');
      }

      const receivedAt = this.clock.now();
      const changed = await tx.shipment.updateMany({
        where: { id: shipmentId, version: dto.version },
        data: {
          status: 'ASSIGNED',
          assignedAt: receivedAt,
          version: { increment: 1 },
          updatedAt: receivedAt,
        },
      });
      if (changed.count !== 1) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      await tx.assignment.create({
        data: {
          shipmentId,
          courierId: dto.courierId,
          assignedByUserId: adminUserId,
          assignedAt: receivedAt,
        },
      });
      // The foreign key is set after the assignment exists so the deferred
      // current-courier invariant holds at commit.
      await tx.shipment.update({
        where: { id: shipmentId },
        data: { currentCourier: { connect: { id: dto.courierId } } },
      });

      await this.events.lock(tx, shipmentId);
      const event = await this.events.append(tx, {
        shipmentId,
        type: 'ASSIGNMENT',
        fromStatus: 'CONFIRMED',
        toStatus: 'ASSIGNED',
        // No courier contact value appears in the description (7.1.10).
        description: `Courier assigned (${courier.employeeCode})`,
        visibility: 'PUBLIC',
        actorUserId: adminUserId,
        occurredAt: receivedAt,
      });

      const persisted = await this.notifications.persist(tx, {
        shipmentId,
        deliveryEventId: event.id,
        recipients: selectAssignmentRecipients({
          ownerUserId: shipment.customer.userId,
          previousCourierUserId: null,
          newCourierUserId: courier.userId,
          initiatorUserId: adminUserId,
          activeAdminUserIds: [],
        }),
        content: (type) =>
          type === 'COURIER_ASSIGNMENT'
            ? {
                title: 'New delivery assignment',
                body: `You are assigned to shipment ${shipment.trackingNumber}.`,
              }
            : {
                title: 'Courier assigned',
                body: `Shipment ${shipment.trackingNumber} has a courier assigned.`,
              },
      });

      await this.audit.append(tx, {
        actorUserId: adminUserId,
        action: 'shipment.assign',
        entityType: 'Assignment',
        entityId: shipmentId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { status: shipment.status, version: shipment.version },
        afterState: { status: 'ASSIGNED', version: shipment.version + 1 },
      });

      const refreshed = await tx.shipment.findUniqueOrThrow({
        where: { id: shipmentId },
        include: SHIPMENT_DETAIL_INCLUDE,
      });

      // Status is emitted before assignment (Requirement 8.2.4).
      const emissions: RealtimeEmission[] = [
        {
          kind: 'shipment-status',
          room: `shipment:${shipmentId}`,
          payload: {
            shipmentId,
            trackingNumber: refreshed.trackingNumber,
            fromStatus: 'CONFIRMED',
            toStatus: 'ASSIGNED',
            eventSequence: event.sequence,
            version: refreshed.version,
            occurredAt: receivedAt.toISOString(),
          },
        },
        {
          kind: 'shipment-assignment',
          room: `shipment:${shipmentId}`,
          payload: {
            shipmentId,
            trackingNumber: refreshed.trackingNumber,
            currentCourier: toAssignedCourierView(refreshed.currentCourier),
            version: refreshed.version,
            occurredAt: receivedAt.toISOString(),
          },
        },
        ...persisted.map(notificationEmission),
      ];

      return {
        value: { view: toShipmentDetailView(refreshed), emissions },
        realtime: emissions,
      };
    });

    return committed.value.view;
  }

  /** Replace the active courier on an ASSIGNED shipment (7.1.12–7.1.17). */
  async reassign(
    shipmentId: string,
    dto: ReassignRequestDto,
    ctx: RequestContext,
    adminUserId: string,
  ): Promise<ShipmentDetailView> {
    const committed = await this.runner.run<{
      view: ShipmentDetailView;
      emissions: RealtimeEmission[];
    }>(async (tx) => {
      const shipment = await this.loadShipment(tx, shipmentId);
      if (shipment.version !== dto.version) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      const courier = await this.loadEligibleCourier(tx, dto.courierId);
      if (shipment.status !== 'ASSIGNED') {
        throw assignmentConflict('Shipment is not in a reassignable status');
      }
      const active = await tx.assignment.findFirst({
        where: { shipmentId, endedAt: null },
        include: { courier: { include: { user: { select: { id: true } } } } },
      });
      if (!active) {
        throw assignmentConflict('Shipment has no active assignment');
      }
      if (active.courierId === dto.courierId) {
        throw assignmentConflict('Courier is already assigned to this shipment');
      }
      if (!courier.eligible) {
        throw assignmentConflict('Courier is not eligible for assignment');
      }

      const receivedAt = this.clock.now();
      // Status and the original assignedAt are preserved (Requirement 7.1.15).
      const changed = await tx.shipment.updateMany({
        where: { id: shipmentId, version: dto.version },
        data: { version: { increment: 1 }, updatedAt: receivedAt },
      });
      if (changed.count !== 1) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      await tx.assignment.update({
        where: { id: active.id },
        data: { endedAt: receivedAt, endedByUserId: adminUserId, endReason: 'REASSIGNED' },
      });
      await tx.assignment.create({
        data: {
          shipmentId,
          courierId: dto.courierId,
          assignedByUserId: adminUserId,
          assignedAt: receivedAt,
        },
      });
      await tx.shipment.update({
        where: { id: shipmentId },
        data: { currentCourier: { connect: { id: dto.courierId } } },
      });

      await this.events.lock(tx, shipmentId);
      const event = await this.events.append(tx, {
        shipmentId,
        type: 'REASSIGNMENT',
        fromStatus: 'ASSIGNED',
        toStatus: 'ASSIGNED',
        description: dto.reason,
        visibility: 'INTERNAL',
        actorUserId: adminUserId,
        occurredAt: receivedAt,
      });

      const persisted = await this.notifications.persist(tx, {
        shipmentId,
        deliveryEventId: event.id,
        recipients: selectReassignmentRecipients({
          ownerUserId: shipment.customer.userId,
          previousCourierUserId: active.courier.user.id,
          newCourierUserId: courier.userId,
          initiatorUserId: adminUserId,
          activeAdminUserIds: [],
        }),
        content: (type) =>
          type === 'COURIER_ASSIGNMENT'
            ? {
                title: 'Assignment updated',
                body: `Assignment for shipment ${shipment.trackingNumber} changed.`,
              }
            : {
                title: 'Courier reassigned',
                body: `Shipment ${shipment.trackingNumber} has a new courier.`,
              },
      });

      await this.audit.append(tx, {
        actorUserId: adminUserId,
        action: 'shipment.reassign',
        entityType: 'Assignment',
        entityId: shipmentId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { version: shipment.version },
        afterState: { version: shipment.version + 1, endReason: 'REASSIGNED' },
      });

      const refreshed = await tx.shipment.findUniqueOrThrow({
        where: { id: shipmentId },
        include: SHIPMENT_DETAIL_INCLUDE,
      });

      const emissions: RealtimeEmission[] = [
        {
          kind: 'shipment-assignment',
          room: `shipment:${shipmentId}`,
          payload: {
            shipmentId,
            trackingNumber: refreshed.trackingNumber,
            currentCourier: toAssignedCourierView(refreshed.currentCourier),
            version: refreshed.version,
            occurredAt: receivedAt.toISOString(),
          },
        },
        ...persisted.map(notificationEmission),
      ];

      return {
        value: { view: toShipmentDetailView(refreshed), emissions },
        realtime: emissions,
      };
    });

    return committed.value.view;
  }

  /** ADMIN assignment history, newest first; performs no write (7.1.20–7.1.21). */
  async history(shipmentId: string): Promise<AssignmentHistoryItem[]> {
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      select: { id: true },
    });
    if (!shipment) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }
    const rows = await this.prisma.assignment.findMany({
      where: { shipmentId },
      orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
      include: {
        courier: { include: { user: true } },
        assignedBy: true,
        endedBy: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      courier: toCourierView(row.courier, row.courier.user),
      assignedBy: toUserView(row.assignedBy),
      endedBy: row.endedBy ? toUserView(row.endedBy) : null,
      assignedAt: row.assignedAt.toISOString(),
      endedAt: row.endedAt ? row.endedAt.toISOString() : null,
      endReason: row.endReason,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * COURIER own assignments as one Shipment_Summary_View per matching shipment,
   * using the newest matching assignment for filtering and ordering (7.1.22–7.1.25).
   */
  async courierAssignments(
    userId: string,
    query: CourierAssignmentQueryDto,
  ): Promise<PaginatedResult<ShipmentSummaryView>> {
    const assignedFrom = parseInstant(query.assignedFrom, 'assignedFrom');
    const assignedTo = parseInstant(query.assignedTo, 'assignedTo');
    if (assignedFrom && assignedTo && assignedFrom.getTime() > assignedTo.getTime()) {
      throw new ApplicationError('VALIDATION_ERROR', 'Invalid date range', {
        details: [{ field: 'assignedFrom', message: 'must not be later than assignedTo' }],
      });
    }

    const courier = await this.prisma.courier.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!courier) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Courier profile not found');
    }

    const { page, limit, sortOrder, skip, take } = resolveListQuery(query);
    const sortBy = query.sortBy ?? 'assignedAt';

    const assignmentWhere: Prisma.AssignmentWhereInput = { courierId: courier.id };
    if (query.active === true) {
      assignmentWhere.endedAt = null;
    } else if (query.active === false) {
      assignmentWhere.endedAt = { not: null };
    }
    if (assignedFrom || assignedTo) {
      assignmentWhere.assignedAt = {
        ...(assignedFrom ? { gte: assignedFrom } : {}),
        ...(assignedTo ? { lte: assignedTo } : {}),
      };
    }

    const where: Prisma.ShipmentWhereInput = { assignments: { some: assignmentWhere } };
    if (query.status) {
      where.status = query.status;
    }

    // `assignedAt` ordering uses the shipment's own assignedAt column; status and
    // updatedAt order directly. Every ordering breaks ties by shipment id.
    const primary =
      sortBy === 'status'
        ? { status: sortOrder }
        : sortBy === 'updatedAt'
          ? { updatedAt: sortOrder }
          : { assignedAt: sortOrder };
    const orderBy: Prisma.ShipmentOrderByWithRelationInput[] = [
      primary as Prisma.ShipmentOrderByWithRelationInput,
      { id: sortOrder },
    ];

    const [total, rows] = await Promise.all([
      this.prisma.shipment.count({ where }),
      this.prisma.shipment.findMany({
        where,
        include: SHIPMENT_DETAIL_INCLUDE,
        orderBy,
        skip,
        take,
      }),
    ]);

    return new PaginatedResult(
      rows.map(toShipmentSummaryView),
      buildPaginationMeta(page, limit, total),
    );
  }

  private async loadShipment(tx: PrismaTransaction, shipmentId: string) {
    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      select: {
        id: true,
        status: true,
        version: true,
        trackingNumber: true,
        customer: { select: { userId: true } },
      },
    });
    if (!shipment) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }
    return shipment;
  }

  /**
   * An eligible courier has `isAvailable: true` and an active COURIER user at
   * commit time (Requirement 7.1.6). An absent courier is a 404.
   */
  private async loadEligibleCourier(tx: PrismaTransaction, courierId: string) {
    const courier = await tx.courier.findUnique({
      where: { id: courierId },
      select: {
        id: true,
        employeeCode: true,
        isAvailable: true,
        userId: true,
        user: { select: { role: true, isActive: true } },
      },
    });
    if (!courier) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Courier not found');
    }
    return {
      ...courier,
      eligible: courier.isAvailable && courier.user.role === 'COURIER' && courier.user.isActive,
    };
  }
}

function assignmentConflict(message: string): ApplicationError {
  return new ApplicationError('ASSIGNMENT_CONFLICT', message);
}

interface PersistedNotificationLike {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  shipmentId: string;
  readAt: Date | null;
  createdAt: Date;
}

function notificationEmission(notification: PersistedNotificationLike): RealtimeEmission {
  return {
    kind: 'notification',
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
  };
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
