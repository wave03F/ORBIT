import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext, Role } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { RealtimeEmission, TransactionRunner } from '../common/contracts/transaction';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction, advisoryXactLock } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import { ACTIVE_DELIVERY_STATUSES } from '../shipments/policies/lifecycle.policy';
import type { ShipmentStatusValue } from '../shipments/policies/lifecycle.policy';
import { ExactLocationView, LocationUpdateRequestDto } from './dto/location.dto';

/** Accepted recordedAt window: 5 minutes before through 30 seconds after receipt. */
const RECORDED_MIN_OFFSET_MS = 5 * 60 * 1000;
const RECORDED_MAX_OFFSET_MS = 30 * 1000;
/** At most one accepted location per shipment per rolling one-second interval. */
const MIN_INTERVAL_MS = 1000;
/** Advisory-lock namespace serializing per-shipment location admission. */
const LOCATION_LOCK_NAMESPACE = 7002;
/** Locations older than this are removed by retention. */
const RETENTION_DAYS = 90;

interface LocationRow {
  latitude: Prisma.Decimal;
  longitude: Prisma.Decimal;
  accuracyMeters: Prisma.Decimal;
  headingDegrees: Prisma.Decimal | null;
  speedMetersPerSecond: Prisma.Decimal | null;
  recordedAt: Date;
}

export function toExactLocationView(row: LocationRow): ExactLocationView {
  return {
    latitude: row.latitude.toNumber(),
    longitude: row.longitude.toNumber(),
    accuracyMeters: row.accuracyMeters.toNumber(),
    headingDegrees: row.headingDegrees === null ? null : row.headingDegrees.toNumber(),
    speedMetersPerSecond:
      row.speedMetersPerSecond === null ? null : row.speedMetersPerSecond.toNumber(),
    recordedAt: row.recordedAt.toISOString(),
  };
}

const LOCATION_SELECT = {
  latitude: true,
  longitude: true,
  accuracyMeters: true,
  headingDegrees: true,
  speedMetersPerSecond: true,
  recordedAt: true,
} as const;

/**
 * Exact courier locations (Requirement 7.2). Writes are restricted to the
 * courier on the active assignment while the shipment is in an active delivery
 * status, bounded by the recorded-time window, strictly increasing per
 * assignment, and admitted at most once per second. Audit records never contain
 * coordinates.
 */
@Injectable()
export class LocationService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly scope: ShipmentScopeResolver,
  ) {}

  /** Record one accepted location (Requirements 7.2.1–7.2.13). */
  async record(
    shipmentId: string,
    dto: LocationUpdateRequestDto,
    ctx: RequestContext,
    userId: string,
    role: Role,
  ): Promise<ExactLocationView> {
    // Only the courier named by the active assignment may write (7.2.2).
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    if (!facts.exists || role !== 'COURIER' || !facts.hasActiveAssignment) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    const receivedAt = this.clock.now();
    const recordedAt = this.resolveRecordedAt(dto.recordedAt, receivedAt);

    const committed = await this.runner.run<{
      view: ExactLocationView;
      emissions: RealtimeEmission[];
    }>(async (tx) => {
      // Serialize concurrent writers for this shipment before admission checks.
      await advisoryXactLock(tx, LOCATION_LOCK_NAMESPACE, shipmentId);

      const shipment = await tx.shipment.findUnique({
        where: { id: shipmentId },
        select: { id: true, status: true, version: true },
      });
      if (!shipment) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
      }
      // Outside an active delivery status the update is an invalid transition.
      if (!ACTIVE_DELIVERY_STATUSES.includes(shipment.status as ShipmentStatusValue)) {
        throw new ApplicationError(
          'INVALID_TRANSITION',
          'Shipment is not in an active delivery status',
        );
      }

      const assignment = await tx.assignment.findFirst({
        where: { shipmentId, endedAt: null },
        select: { id: true, courierId: true },
      });
      if (!assignment || assignment.courierId !== facts.ownCourierId) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
      }

      const newest = await tx.courierLocation.findFirst({
        where: { shipmentId, assignmentId: assignment.id },
        orderBy: [{ recordedAt: 'desc' }, { receivedAt: 'desc' }, { id: 'desc' }],
        select: { recordedAt: true, receivedAt: true },
      });

      // One accepted location per rolling one-second interval (7.2.8–7.2.10).
      if (newest && receivedAt.getTime() - newest.receivedAt.getTime() < MIN_INTERVAL_MS) {
        const remainingMs = MIN_INTERVAL_MS - (receivedAt.getTime() - newest.receivedAt.getTime());
        throw new ApplicationError(
          'RATE_LIMITED',
          'Location updates are limited to one per second',
          {
            retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
          },
        );
      }
      // recordedAt must be strictly later than every persisted value (7.2.6–7.2.7).
      if (newest && recordedAt.getTime() <= newest.recordedAt.getTime()) {
        throw new ApplicationError('STALE_LOCATION', 'Recorded time is not newer than the latest');
      }

      const created = await tx.courierLocation.create({
        data: {
          shipmentId,
          courierId: assignment.courierId,
          assignmentId: assignment.id,
          latitude: new Prisma.Decimal(dto.latitude),
          longitude: new Prisma.Decimal(dto.longitude),
          accuracyMeters: new Prisma.Decimal(dto.accuracyMeters),
          headingDegrees:
            dto.headingDegrees === undefined ? null : new Prisma.Decimal(dto.headingDegrees),
          speedMetersPerSecond:
            dto.speedMetersPerSecond === undefined
              ? null
              : new Prisma.Decimal(dto.speedMetersPerSecond),
          recordedAt,
          receivedAt,
        },
        select: LOCATION_SELECT,
      });

      // Coordinates and measurements are omitted from the audit (7.2.13).
      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'shipment.location_update',
        entityType: 'CourierLocation',
        entityId: shipmentId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { accepted: true, assignmentId: assignment.id },
      });

      const view = toExactLocationView(created);
      const emissions: RealtimeEmission[] = [
        {
          kind: 'shipment-location',
          room: `shipment:${shipmentId}`,
          payload: { shipmentId, location: view, version: shipment.version },
        },
      ];
      return { value: { view, emissions }, realtime: emissions };
    });

    return committed.value.view;
  }

  /**
   * Latest exact location for the owner, the active-assignment courier, or an
   * ADMIN. Ties break by receivedAt then id (Requirement 7.2.14–7.2.16).
   */
  async latest(shipmentId: string, userId: string, role: Role): Promise<ExactLocationView> {
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    const permitted =
      facts.exists &&
      (role === 'ADMIN' ||
        (role === 'CUSTOMER' && facts.isOwner) ||
        (role === 'COURIER' && facts.hasActiveAssignment));
    if (!permitted) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Location not found');
    }

    const row = await this.prisma.courierLocation.findFirst({
      where: { shipmentId },
      orderBy: [{ recordedAt: 'desc' }, { receivedAt: 'desc' }, { id: 'desc' }],
      select: LOCATION_SELECT,
    });
    if (!row) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Location not found');
    }
    return toExactLocationView(row);
  }

  /**
   * Delete locations older than 90 days using one execution time and append a
   * coordinate-free maintenance audit in the same transaction (7.2.19–7.2.22).
   */
  async runRetention(requestId: string): Promise<{ deletedCount: number; cutoff: string }> {
    const executionTime = this.clock.now();
    const cutoff = new Date(executionTime.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);

    const committed = await this.runner.run<{ deletedCount: number; cutoff: string }>(
      async (tx) => {
        const result = await tx.courierLocation.deleteMany({
          where: { recordedAt: { lt: cutoff } },
        });
        await this.audit.append(tx, {
          actorUserId: null,
          action: 'location.retention',
          entityType: 'CourierLocation',
          entityId: 'retention',
          requestId,
          ipAddress: 'system',
          userAgent: null,
          afterState: { cutoff: cutoff.toISOString(), deletedCount: result.count },
        });
        return {
          value: { deletedCount: result.count, cutoff: cutoff.toISOString() },
          realtime: [],
        };
      },
    );

    return committed.value;
  }

  /**
   * Resolve the accepted recorded time. A value outside the inclusive window is
   * a validation failure (Requirements 7.2.4–7.2.5).
   */
  private resolveRecordedAt(supplied: string, receivedAt: Date): Date {
    const parsed = new Date(supplied);
    if (Number.isNaN(parsed.getTime())) {
      throw new ApplicationError('VALIDATION_ERROR', 'Invalid recorded time', {
        details: [{ field: 'recordedAt', message: 'must be an RFC 3339 timestamp' }],
      });
    }
    const earliest = receivedAt.getTime() - RECORDED_MIN_OFFSET_MS;
    const latest = receivedAt.getTime() + RECORDED_MAX_OFFSET_MS;
    if (parsed.getTime() < earliest || parsed.getTime() > latest) {
      throw new ApplicationError('VALIDATION_ERROR', 'Recorded time is outside the window', {
        details: [
          {
            field: 'recordedAt',
            message: 'must be within 5 minutes before and 30 seconds after receipt',
          },
        ],
      });
    }
    return parsed;
  }
}

export {
  RECORDED_MIN_OFFSET_MS,
  RECORDED_MAX_OFFSET_MS,
  MIN_INTERVAL_MS,
  RETENTION_DAYS,
  LOCATION_LOCK_NAMESPACE,
};
