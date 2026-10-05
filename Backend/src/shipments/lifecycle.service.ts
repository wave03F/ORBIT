import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext, Role } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { RealtimeEmission, TransactionRunner } from '../common/contracts/transaction';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { EventSequenceWriter } from '../events/event-sequence.writer';
import {
  NotificationWriter,
  selectStatusTransitionRecipients,
} from '../notifications/notification.writer';
import { StatusTransitionRequestDto } from './dto/shipment.dto';
import {
  decideTransition,
  describeTransition,
  LIFECYCLE_TIMESTAMP_FIELD,
  ShipmentStatusValue,
  TERMINAL_STATUSES,
} from './policies/lifecycle.policy';
import { ShipmentScopeResolver } from './queries/shipment-scope.resolver';
import { ShipmentDetailView, toShipmentDetailView } from './views/shipment-views';

const SHIPMENT_DETAIL_INCLUDE = {
  addresses: true,
  currentCourier: { include: { user: true } },
} as const;

/** End reason recorded when a terminal status closes the active assignment. */
const TERMINAL_END_REASON: Partial<Record<ShipmentStatusValue, string>> = {
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  RETURNED: 'RETURNED',
};

/**
 * Lifecycle orchestration (Requirements 5.3.1–5.3.26). Owns the whole accepted
 * transition: status, version, lifecycle timestamp, contiguous events,
 * notifications, terminal assignment close, and audit — all in one transaction.
 * Realtime emissions are returned in the commit plan so they are dispatched only
 * after a successful commit.
 */
@Injectable()
export class LifecycleService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly audit: AuditWriter,
    private readonly events: EventSequenceWriter,
    private readonly notifications: NotificationWriter,
    private readonly scope: ShipmentScopeResolver,
  ) {}

  async transition(
    shipmentId: string,
    dto: StatusTransitionRequestDto,
    ctx: RequestContext,
    userId: string,
    role: Role,
  ): Promise<ShipmentDetailView> {
    // Order: DTO (pipe) -> resource scope -> version -> transition policy.
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    this.scope.assertMutable(facts, role);

    const committed = await this.runner.run<{
      view: ShipmentDetailView;
      emissions: RealtimeEmission[];
    }>(async (tx) => {
      const current = await tx.shipment.findUnique({
        where: { id: shipmentId },
        include: { ...SHIPMENT_DETAIL_INCLUDE, customer: { select: { userId: true } } },
      });
      if (!current) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
      }
      if (current.version !== dto.version) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      const source = current.status as ShipmentStatusValue;
      const target = dto.status as ShipmentStatusValue;

      const decision = decideTransition({
        source,
        target,
        actor: role,
        isOwner: facts.isOwner,
        isActiveCourier: facts.hasActiveAssignment,
        operation: 'STATUS',
        reasonCode: dto.reasonCode ?? null,
        note: dto.note ?? null,
        deliveredTo: dto.deliveredTo ?? null,
      });
      if (!decision.accepted) {
        throw new ApplicationError(decision.code, decision.message, {
          ...(decision.field
            ? { details: [{ field: decision.field, message: decision.message }] }
            : {}),
        });
      }

      const receivedAt = this.clock.now();

      // Status, version, and the single named lifecycle timestamp.
      const data: Prisma.ShipmentUpdateManyMutationInput = {
        status: target,
        version: { increment: 1 },
        updatedAt: receivedAt,
      };
      const timestampField = LIFECYCLE_TIMESTAMP_FIELD[target];
      if (timestampField) {
        // Reattempt OUT_FOR_DELIVERY and later DELIVERY_FAILED replace their own
        // timestamp; every first arrival sets it from null (5.3.16–5.3.17).
        (data as Record<string, unknown>)[timestampField] = receivedAt;
      }
      const changed = await tx.shipment.updateMany({
        where: { id: shipmentId, version: dto.version },
        data,
      });
      if (changed.count !== 1) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      if (TERMINAL_STATUSES.includes(target)) {
        await tx.shipment.update({
          where: { id: shipmentId },
          data: { currentCourier: { disconnect: true } },
        });
      }

      // The courier active before this transition, for notifications and close.
      const activeAssignment = await tx.assignment.findFirst({
        where: { shipmentId, endedAt: null },
        include: { courier: { include: { user: { select: { id: true } } } } },
      });

      // Terminal statuses close the active assignment (5.3.23).
      const endReason = TERMINAL_END_REASON[target];
      if (endReason && activeAssignment) {
        await tx.assignment.update({
          where: { id: activeAssignment.id },
          data: {
            endedAt: receivedAt,
            endedByUserId: userId,
            endReason: endReason as never,
          },
        });
      }

      await this.events.lock(tx, shipmentId);
      const statusEvent = await this.events.append(tx, {
        shipmentId,
        type: 'STATUS_CHANGED',
        fromStatus: source,
        toStatus: target,
        description: describeTransition(target, dto.note),
        reasonCode: dto.reasonCode ?? null,
        visibility: 'PUBLIC',
        actorUserId: userId,
        occurredAt: receivedAt,
      });

      // DELIVERED appends an adjacent proof-of-delivery event (5.3.20).
      if (target === 'DELIVERED') {
        await this.events.append(tx, {
          shipmentId,
          type: 'PROOF_OF_DELIVERY',
          fromStatus: null,
          toStatus: null,
          description: `Delivered to ${dto.deliveredTo ?? ''}`.trim(),
          visibility: 'PUBLIC',
          actorUserId: userId,
          occurredAt: receivedAt,
        });
      }

      // Notifications for the exact recipient set (5.3.21–5.3.22).
      const activeAdmins =
        target === 'DELIVERY_FAILED'
          ? await tx.user.findMany({
              where: { role: 'ADMIN', isActive: true },
              select: { id: true },
            })
          : [];
      const recipients = selectStatusTransitionRecipients(
        {
          ownerUserId: current.customer.userId,
          previousCourierUserId: activeAssignment?.courier.user.id ?? null,
          newCourierUserId: null,
          initiatorUserId: userId,
          activeAdminUserIds: activeAdmins.map((admin) => admin.id),
        },
        target,
      );
      const persisted = await this.notifications.persist(tx, {
        shipmentId,
        deliveryEventId: statusEvent.id,
        recipients,
        content: (type) =>
          type === 'DELIVERY_EXCEPTION'
            ? {
                title: 'Delivery exception',
                body: `Shipment ${current.trackingNumber} reported a delivery exception.`,
              }
            : {
                title: 'Shipment status updated',
                body: `Shipment ${current.trackingNumber} is now ${target}.`,
              },
      });

      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'shipment.status_transition',
        entityType: 'Shipment',
        entityId: shipmentId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { status: source, version: current.version },
        afterState: { status: target, version: current.version + 1 },
      });

      const refreshed = await tx.shipment.findUniqueOrThrow({
        where: { id: shipmentId },
        include: SHIPMENT_DETAIL_INCLUDE,
      });

      // Allowlisted post-commit emissions; the dispatcher sends them in order.
      const emissions: RealtimeEmission[] = [
        {
          kind: 'shipment-status',
          room: `shipment:${shipmentId}`,
          payload: {
            shipmentId,
            trackingNumber: refreshed.trackingNumber,
            fromStatus: source,
            toStatus: target,
            eventSequence: statusEvent.sequence,
            version: refreshed.version,
            occurredAt: receivedAt.toISOString(),
          },
        },
        ...persisted.map((notification) => ({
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
        })),
      ];

      return {
        value: { view: toShipmentDetailView(refreshed), emissions },
        realtime: emissions,
      };
    });

    return committed.value.view;
  }
}
