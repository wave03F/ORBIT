import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { ApplicationError } from '../common/errors/application-error';
import { PrismaService } from '../persistence/prisma.service';
import { TRACKING_NUMBER_PATTERN } from '../shipments/policies/shipment-identity.policy';
import {
  ApproximateLocationView,
  PublicEventView,
  PublicLocalityView,
  PublicTrackingView,
  PUBLIC_ACTIVE_STATUSES,
  roundHalfAwayFromZero,
} from './public-tracking.view';

/** Admission window: at most 60 requests per source IP per 300 seconds. */
export const PUBLIC_TRACKING_LIMIT = 60;
export const PUBLIC_TRACKING_WINDOW_SECONDS = 300;

/** The single indistinguishable public failure (Requirement 11.1.7). */
const NOT_FOUND_MESSAGE = 'Tracking resource not found';

function uniformNotFound(): ApplicationError {
  return new ApplicationError('RESOURCE_NOT_FOUND', NOT_FOUND_MESSAGE);
}

/**
 * Privacy-preserving public tracking (Requirements 11.1, 11.2). The service
 * executes zero database writes and makes zero outbound calls. Admission is
 * enforced ahead of this service by route metadata on the controller, so the
 * limit applies before format evaluation, lookup, and ETag handling.
 */
@Injectable()
export class PublicTrackingService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
  ) {}

  /** Build the exact public projection, or throw the uniform 404. */
  async view(trackingNumber: string): Promise<PublicTrackingView> {
    if (!TRACKING_NUMBER_PATTERN.test(trackingNumber)) {
      throw uniformNotFound();
    }

    const shipment = await this.prisma.shipment.findUnique({
      where: { trackingNumber },
      select: {
        id: true,
        trackingNumber: true,
        status: true,
        serviceLevel: true,
        estimatedDeliveryAt: true,
        deliveredAt: true,
        updatedAt: true,
        addresses: {
          select: { kind: true, city: true, stateOrProvince: true, countryCode: true },
        },
        deliveryEvents: {
          where: { visibility: 'PUBLIC' },
          orderBy: { sequence: 'asc' },
          select: {
            type: true,
            toStatus: true,
            description: true,
            locationText: true,
            occurredAt: true,
          },
        },
      },
    });
    if (!shipment) {
      throw uniformNotFound();
    }

    const origin = locality(shipment.addresses, 'PICKUP');
    const destination = locality(shipment.addresses, 'DELIVERY');
    if (!origin || !destination) {
      // A shipment without both localities cannot be projected publicly.
      throw uniformNotFound();
    }

    const events: PublicEventView[] = shipment.deliveryEvents.map((event) => ({
      type: event.type,
      toStatus: event.toStatus,
      description: event.description,
      locationText: event.locationText,
      occurredAt: event.occurredAt.toISOString(),
    }));

    const base: PublicTrackingView = {
      trackingNumber: shipment.trackingNumber,
      status: shipment.status,
      serviceLevel: shipment.serviceLevel,
      origin,
      destination,
      estimatedDeliveryAt: shipment.estimatedDeliveryAt?.toISOString() ?? null,
      deliveredAt: shipment.deliveredAt?.toISOString() ?? null,
      lastUpdatedAt: shipment.updatedAt.toISOString(),
      events,
    };

    const courierLocation = await this.approximateLocation(shipment.id, shipment.status);
    return courierLocation === undefined ? base : { ...base, courierLocation };
  }

  /**
   * Select the newest location of the current active assignment that is at
   * least `delayMinutes` old, then round it. Returns `undefined` whenever the
   * feature is disabled, the status is inactive, there is no active
   * assignment, or no record is old enough (Requirements 11.2.1, 11.2.4,
   * 11.2.7-11.2.9).
   */
  private async approximateLocation(
    shipmentId: string,
    status: string,
  ): Promise<ApproximateLocationView | undefined> {
    const settings = this.config.publicTracking;
    if (!settings.approximateLocationEnabled) {
      return undefined;
    }
    if (!(PUBLIC_ACTIVE_STATUSES as readonly string[]).includes(status)) {
      return undefined;
    }

    const assignment = await this.prisma.assignment.findFirst({
      where: { shipmentId, endedAt: null },
      orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!assignment) {
      return undefined;
    }

    const cutoff = new Date(this.clock.now().getTime() - settings.delayMinutes * 60_000);
    const record = await this.prisma.courierLocation.findFirst({
      where: { assignmentId: assignment.id, recordedAt: { lte: cutoff } },
      orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
      select: { latitude: true, longitude: true, recordedAt: true },
    });
    if (!record) {
      return undefined;
    }

    return {
      latitude: roundHalfAwayFromZero(record.latitude.toNumber(), settings.decimalPlaces),
      longitude: roundHalfAwayFromZero(record.longitude.toNumber(), settings.decimalPlaces),
      recordedAt: record.recordedAt.toISOString(),
    };
  }
}

interface AddressRow {
  readonly kind: string;
  readonly city: string;
  readonly stateOrProvince: string;
  readonly countryCode: string;
}

function locality(rows: readonly AddressRow[], kind: string): PublicLocalityView | null {
  const row = rows.find((candidate) => candidate.kind === kind);
  if (!row) {
    return null;
  }
  return {
    city: row.city,
    stateOrProvince: row.stateOrProvince,
    countryCode: row.countryCode,
  };
}
