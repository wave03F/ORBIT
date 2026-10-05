import { Inject, Injectable } from '@nestjs/common';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { PrismaService } from '../persistence/prisma.service';
import {
  AnalyticsStatus,
  BUCKET_FIELD_FOR_STATUS,
  resolveAnalyticsQuery,
  roundHalfUpHundredth,
  ShipmentAnalyticsQueryDto,
  STATUS_TIMESTAMP_FIELD,
  withinInterval,
} from './dto/analytics.dto';
import { clippedWindow, generateBuckets, nextBucketStart } from './bucket.util';

const ALL_STATUSES = Object.keys(STATUS_TIMESTAMP_FIELD) as AnalyticsStatus[];

export interface OverviewView {
  readonly totalShipments: number;
  readonly created: number;
  readonly confirmed: number;
  readonly assigned: number;
  readonly pickedUp: number;
  readonly inTransit: number;
  readonly outForDelivery: number;
  readonly delivered: number;
  readonly deliveryFailed: number;
  readonly cancelled: number;
  readonly returned: number;
  readonly deliveredShipments: number;
  readonly deliveryFailedShipments: number;
  readonly cancelledShipments: number;
  readonly activeCustomers: number;
  readonly activeCouriers: number;
  readonly availableCouriers: number;
}

export interface ShipmentBucketView {
  readonly bucketStart: string;
  readonly created: number;
  readonly confirmed: number;
  readonly assigned: number;
  readonly pickedUp: number;
  readonly inTransit: number;
  readonly outForDelivery: number;
  readonly delivered: number;
  readonly deliveryFailed: number;
  readonly cancelled: number;
  readonly returned: number;
}

export interface CourierMetricView {
  readonly id: string;
  readonly employeeCode: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly assignedCount: number;
  readonly deliveredCount: number;
  readonly deliveryFailedCount: number;
  readonly activeCount: number;
  readonly averageDeliveryMinutes: number | null;
}

/** The lifecycle timestamp columns the analytics queries select. */
const LIFECYCLE_SELECT = {
  createdAt: true,
  confirmedAt: true,
  assignedAt: true,
  pickedUpAt: true,
  inTransitAt: true,
  outForDeliveryAt: true,
  deliveredAt: true,
  deliveryFailedAt: true,
  cancelledAt: true,
  returnedAt: true,
} as const;

type LifecycleRow = Record<string, Date | null>;

/**
 * ADMIN-only aggregate analytics (Requirement 9.2). Every interval metric uses
 * the half-open interval `[from, to)` and the exact status-to-timestamp map.
 * Reads execute zero database writes and expose no customer identity, contact
 * value, address, coordinate, package description, token, or audit data.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
  ) {}

  /** Outcome counts plus current active/available profile counts (9.2.9–9.2.11). */
  async overview(query: ShipmentAnalyticsQueryDto): Promise<OverviewView> {
    const { from, to } = resolveAnalyticsQuery(query, this.clock.now());

    const [rows, activeCustomers, activeCouriers, availableCouriers] = await Promise.all([
      this.prisma.shipment.findMany({ select: LIFECYCLE_SELECT }),
      this.prisma.customer.count({ where: { user: { isActive: true } } }),
      this.prisma.courier.count({ where: { user: { isActive: true } } }),
      this.prisma.courier.count({ where: { isAvailable: true, user: { isActive: true } } }),
    ]);

    const counts = countByStatus(rows as LifecycleRow[], from, to);
    const totalShipments = (rows as LifecycleRow[]).filter((row) => {
      const createdAt = row.createdAt;
      return createdAt instanceof Date && withinInterval(createdAt, from, to);
    }).length;

    return {
      totalShipments,
      created: counts.CREATED,
      confirmed: counts.CONFIRMED,
      assigned: counts.ASSIGNED,
      pickedUp: counts.PICKED_UP,
      inTransit: counts.IN_TRANSIT,
      outForDelivery: counts.OUT_FOR_DELIVERY,
      delivered: counts.DELIVERED,
      deliveryFailed: counts.DELIVERY_FAILED,
      cancelled: counts.CANCELLED,
      returned: counts.RETURNED,
      deliveredShipments: counts.DELIVERED,
      deliveryFailedShipments: counts.DELIVERY_FAILED,
      cancelledShipments: counts.CANCELLED,
      activeCustomers,
      activeCouriers,
      availableCouriers,
    };
  }

  /** One row per local calendar bucket intersecting the interval (9.2.13–9.2.14). */
  async shipments(query: ShipmentAnalyticsQueryDto): Promise<ShipmentBucketView[]> {
    const { from, to, timezone, bucket } = resolveAnalyticsQuery(query, this.clock.now());
    const rows = (await this.prisma.shipment.findMany({
      select: LIFECYCLE_SELECT,
    })) as LifecycleRow[];

    const starts = generateBuckets(from, to, timezone, bucket);
    return starts.map((start) => {
      const end = nextBucketStart(start, timezone, bucket);
      const { windowStart, windowEnd } = clippedWindow(start, end, from, to);
      const counts = countByStatus(rows, windowStart, windowEnd);
      const view: Record<string, unknown> = { bucketStart: start.toISOString() };
      for (const status of ALL_STATUSES) {
        view[BUCKET_FIELD_FOR_STATUS[status]] = counts[status];
      }
      return view as unknown as ShipmentBucketView;
    });
  }

  /** Per-courier metrics ordered by employee code then id (9.2.15–9.2.20). */
  async couriers(query: ShipmentAnalyticsQueryDto): Promise<CourierMetricView[]> {
    const { from, to } = resolveAnalyticsQuery(query, this.clock.now());

    const couriers = await this.prisma.courier.findMany({
      orderBy: [{ employeeCode: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        employeeCode: true,
        user: { select: { firstName: true, lastName: true } },
      },
    });
    if (couriers.length === 0) {
      return [];
    }

    const assignments = await this.prisma.assignment.findMany({
      select: {
        courierId: true,
        shipmentId: true,
        assignedAt: true,
        endedAt: true,
        endReason: true,
      },
    });
    const failureEvents = await this.prisma.deliveryEvent.findMany({
      where: { toStatus: 'DELIVERY_FAILED' },
      select: { shipmentId: true, occurredAt: true },
    });
    const shipments = await this.prisma.shipment.findMany({
      select: { id: true, pickedUpAt: true, deliveredAt: true },
    });
    const shipmentById = new Map(shipments.map((row) => [row.id, row]));

    return couriers.map((courier) => {
      const own = assignments.filter((row) => row.courierId === courier.id);

      // assignedAt inside the interval (Requirement 9.2.16).
      const assignedCount = own.filter((row) => withinInterval(row.assignedAt, from, to)).length;

      // endReason DELIVERED with endedAt inside the interval (9.2.16).
      const deliveredAssignments = own.filter(
        (row) =>
          row.endReason === 'DELIVERED' &&
          row.endedAt !== null &&
          withinInterval(row.endedAt, from, to),
      );
      const deliveredCount = deliveredAssignments.length;

      // A failure event credited to this courier's assignment window (9.2.17).
      const deliveryFailedCount = failureEvents.filter((event) => {
        if (!withinInterval(event.occurredAt, from, to)) {
          return false;
        }
        return own.some(
          (row) =>
            row.shipmentId === event.shipmentId &&
            row.assignedAt.getTime() <= event.occurredAt.getTime() &&
            (row.endedAt === null || event.occurredAt.getTime() < row.endedAt.getTime()),
        );
      }).length;

      // Assigned before `to` and still open at `to` (Requirement 9.2.18).
      const activeCount = own.filter(
        (row) =>
          row.assignedAt.getTime() < to.getTime() &&
          (row.endedAt === null || row.endedAt.getTime() > to.getTime()),
      ).length;

      // Mean of (deliveredAt - pickedUpAt) in minutes for credited shipments
      // whose deliveredAt falls inside the interval (Requirement 9.2.19).
      const samples: number[] = [];
      for (const assignment of deliveredAssignments) {
        const shipment = shipmentById.get(assignment.shipmentId);
        if (!shipment || shipment.pickedUpAt === null || shipment.deliveredAt === null) {
          continue;
        }
        if (!withinInterval(shipment.deliveredAt, from, to)) {
          continue;
        }
        const seconds = (shipment.deliveredAt.getTime() - shipment.pickedUpAt.getTime()) / 1000;
        samples.push(seconds / 60);
      }
      const averageDeliveryMinutes =
        samples.length === 0
          ? null
          : roundHalfUpHundredth(samples.reduce((sum, v) => sum + v, 0) / samples.length);

      return {
        id: courier.id,
        employeeCode: courier.employeeCode,
        firstName: courier.user.firstName,
        lastName: courier.user.lastName,
        assignedCount,
        deliveredCount,
        deliveryFailedCount,
        activeCount,
        averageDeliveryMinutes,
      };
    });
  }
}

/** Count rows whose mapped lifecycle timestamp falls inside `[from, to)`. */
function countByStatus(
  rows: readonly LifecycleRow[],
  from: Date,
  to: Date,
): Record<AnalyticsStatus, number> {
  const counts = Object.fromEntries(ALL_STATUSES.map((status) => [status, 0])) as Record<
    AnalyticsStatus,
    number
  >;
  for (const row of rows) {
    for (const status of ALL_STATUSES) {
      const value = row[STATUS_TIMESTAMP_FIELD[status]];
      if (value instanceof Date && withinInterval(value, from, to)) {
        counts[status] += 1;
      }
    }
  }
  return counts;
}
