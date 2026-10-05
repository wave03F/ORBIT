import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext, Role } from '../common/contracts/request-context';
import { PaginatedResult } from '../common/contracts/envelope';
import { buildPaginationMeta } from '../common/pagination/pagination.util';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { EventSequenceWriter } from '../events/event-sequence.writer';
import {
  ShipmentCreateRequestDto,
  ShipmentListQueryDto,
  ShipmentUpdateRequestDto,
} from './dto/shipment.dto';
import {
  equivalentPickupAndDelivery,
  MAX_TRACKING_CANDIDATES,
  TrackingNumberGenerator,
} from './policies/shipment-identity.policy';
import { ShipmentScopeResolver } from './queries/shipment-scope.resolver';
import {
  ShipmentDetailView,
  ShipmentSummaryView,
  toShipmentDetailView,
  toShipmentSummaryView,
  toTrackingTimelineView,
  TrackingTimelineView,
} from './views/shipment-views';

/** Full relation selection required by Shipment_Detail_View. */
const SHIPMENT_DETAIL_INCLUDE = {
  addresses: true,
  currentCourier: { include: { user: true } },
} as const;

/** Statuses an ADMIN may still patch (Requirement 5.1.10, 5.1.14). */
const ADMIN_PATCHABLE_STATUSES = ['CREATED', 'CONFIRMED', 'ASSIGNED'];

/** Prisma unique-constraint name reported for a tracking-number clash. */
function isTrackingNumberConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as { code?: unknown; meta?: { target?: unknown } };
  if (candidate.code !== 'P2002') {
    return false;
  }
  const target = candidate.meta?.target;
  const joined = Array.isArray(target) ? target.join('_') : String(target ?? '');
  return joined.includes('tracking_number') || joined.includes('trackingNumber');
}

@Injectable()
export class ShipmentService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly events: EventSequenceWriter,
    private readonly scope: ShipmentScopeResolver,
    private readonly tracking: TrackingNumberGenerator,
  ) {}

  /**
   * Create one shipment with both addresses, the sequence-1 public event, and a
   * sanitized audit record in one transaction. Only a named tracking-number
   * conflict is retried, at most five candidate inserts total
   * (Requirements 5.1.1–5.1.8).
   */
  async create(
    dto: ShipmentCreateRequestDto,
    ctx: RequestContext,
    userId: string,
  ): Promise<ShipmentDetailView> {
    if (equivalentPickupAndDelivery(dto.pickupAddress, dto.deliveryAddress)) {
      throw new ApplicationError(
        'VALIDATION_ERROR',
        'Pickup and delivery addresses are identical',
        {
          details: [{ field: 'deliveryAddress', message: 'must differ from pickupAddress' }],
        },
      );
    }

    const customer = await this.prisma.customer.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!customer) {
      throw new ApplicationError('FORBIDDEN', 'Only a customer may create a shipment');
    }

    let lastConflict: unknown = null;
    for (let attempt = 0; attempt < MAX_TRACKING_CANDIDATES; attempt += 1) {
      const trackingNumber = this.tracking.candidate();
      try {
        const committed = await this.runner.run<ShipmentDetailView>(async (tx) => {
          const receivedAt = this.clock.now();
          const shipment = await tx.shipment.create({
            data: {
              trackingNumber,
              customerId: customer.id,
              status: 'CREATED',
              serviceLevel: dto.serviceLevel,
              description: dto.package.description,
              weightGrams: dto.package.weightGrams,
              lengthMm: dto.package.lengthMm,
              widthMm: dto.package.widthMm,
              heightMm: dto.package.heightMm,
              declaredValueCents: dto.package.declaredValueCents,
              currency: dto.package.currency,
              specialInstructions: dto.package.specialInstructions ?? null,
              version: 1,
              addresses: {
                create: [
                  addressCreateData(dto.pickupAddress, 'PICKUP'),
                  addressCreateData(dto.deliveryAddress, 'DELIVERY'),
                ],
              },
            },
            include: SHIPMENT_DETAIL_INCLUDE,
          });

          await this.events.lock(tx, shipment.id);
          await this.events.append(tx, {
            shipmentId: shipment.id,
            type: 'STATUS_CHANGED',
            fromStatus: null,
            toStatus: 'CREATED',
            description: 'Shipment created',
            visibility: 'PUBLIC',
            actorUserId: userId,
            occurredAt: receivedAt,
          });

          await this.audit.append(tx, {
            actorUserId: userId,
            action: 'shipment.create',
            entityType: 'Shipment',
            entityId: shipment.id,
            requestId: ctx.requestId,
            ipAddress: ctx.sourceIp,
            userAgent: ctx.userAgent,
            afterState: {
              status: shipment.status,
              serviceLevel: shipment.serviceLevel,
              version: shipment.version,
            },
          });

          return { value: toShipmentDetailView(shipment), realtime: [] };
        });
        return committed.value;
      } catch (error) {
        if (isTrackingNumberConflict(error)) {
          lastConflict = error;
          continue;
        }
        throw error;
      }
    }

    // Every candidate collided; the whole creation rolled back each time.
    void lastConflict;
    throw new ApplicationError('INTERNAL_ERROR', 'Could not allocate a tracking number', {
      httpStatus: 503,
    });
  }

  /**
   * Versioned patch. Replaces only supplied top-level values, conditions the
   * update on `(id, version)`, and increments version exactly once
   * (Requirements 5.1.9–5.1.16).
   */
  async update(
    shipmentId: string,
    dto: ShipmentUpdateRequestDto,
    ctx: RequestContext,
    userId: string,
    role: Role,
  ): Promise<ShipmentDetailView> {
    const hasChange =
      dto.serviceLevel !== undefined ||
      dto.package !== undefined ||
      dto.pickupAddress !== undefined ||
      dto.deliveryAddress !== undefined;
    if (!hasChange) {
      throw new ApplicationError('VALIDATION_ERROR', 'No updatable field supplied', {
        details: [
          {
            field: 'body',
            message:
              'at least one of serviceLevel, package, pickupAddress, or deliveryAddress is required',
          },
        ],
      });
    }

    const facts = await this.scope.factsFor(shipmentId, userId, role);
    // A COURIER never has shipment patch scope; owner/ADMIN only.
    if (role === 'COURIER') {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }
    if (!facts.exists || (role === 'CUSTOMER' && !facts.isOwner)) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    const committed = await this.runner.run<ShipmentDetailView>(async (tx) => {
      const current = await tx.shipment.findUnique({
        where: { id: shipmentId },
        include: SHIPMENT_DETAIL_INCLUDE,
      });
      if (!current) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
      }

      // Version is evaluated before status/actor policy (Requirement 5.1.11).
      if (current.version !== dto.version) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      if (role === 'CUSTOMER' && current.status !== 'CREATED') {
        throw new ApplicationError('INVALID_TRANSITION', 'Shipment can no longer be edited');
      }
      if (role === 'ADMIN' && !ADMIN_PATCHABLE_STATUSES.includes(current.status)) {
        throw new ApplicationError('INVALID_TRANSITION', 'Shipment can no longer be edited');
      }

      // Recheck address identity against the resulting pair.
      const pickupAfter = dto.pickupAddress ?? addressOf(current.addresses, 'PICKUP');
      const deliveryAfter = dto.deliveryAddress ?? addressOf(current.addresses, 'DELIVERY');
      if (equivalentPickupAndDelivery(pickupAfter, deliveryAfter)) {
        throw new ApplicationError(
          'VALIDATION_ERROR',
          'Pickup and delivery addresses are identical',
          { details: [{ field: 'deliveryAddress', message: 'must differ from pickupAddress' }] },
        );
      }

      const data: Prisma.ShipmentUpdateManyMutationInput = { version: { increment: 1 } };
      if (dto.serviceLevel !== undefined) {
        data.serviceLevel = dto.serviceLevel;
      }
      if (dto.package !== undefined) {
        data.description = dto.package.description;
        data.weightGrams = dto.package.weightGrams;
        data.lengthMm = dto.package.lengthMm;
        data.widthMm = dto.package.widthMm;
        data.heightMm = dto.package.heightMm;
        data.declaredValueCents = dto.package.declaredValueCents;
        data.currency = dto.package.currency;
        data.specialInstructions = dto.package.specialInstructions ?? null;
      }

      // Conditional update on (id, version) so a stale writer affects zero rows.
      const changed = await tx.shipment.updateMany({
        where: { id: shipmentId, version: dto.version },
        data,
      });
      if (changed.count !== 1) {
        throw new ApplicationError('VERSION_CONFLICT', 'Shipment version is stale');
      }

      if (dto.pickupAddress !== undefined) {
        await tx.address.update({
          where: { shipmentId_kind: { shipmentId, kind: 'PICKUP' } },
          data: addressUpdateData(dto.pickupAddress),
        });
      }
      if (dto.deliveryAddress !== undefined) {
        await tx.address.update({
          where: { shipmentId_kind: { shipmentId, kind: 'DELIVERY' } },
          data: addressUpdateData(dto.deliveryAddress),
        });
      }

      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'shipment.update',
        entityType: 'Shipment',
        entityId: shipmentId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { version: current.version, serviceLevel: current.serviceLevel },
        afterState: {
          version: current.version + 1,
          serviceLevel: dto.serviceLevel ?? current.serviceLevel,
        },
      });

      const refreshed = await tx.shipment.findUniqueOrThrow({
        where: { id: shipmentId },
        include: SHIPMENT_DETAIL_INCLUDE,
      });
      return { value: toShipmentDetailView(refreshed), realtime: [] };
    });

    return committed.value;
  }

  /** Scoped collection with intersected filters (Requirements 5.2.1–5.2.8). */
  async list(
    query: ShipmentListQueryDto,
    userId: string,
    role: Role,
  ): Promise<PaginatedResult<ShipmentSummaryView>> {
    if (role !== 'ADMIN' && (query.customerId || query.courierId)) {
      throw new ApplicationError('VALIDATION_ERROR', 'Filter is not available for this role', {
        details: [{ field: 'customerId', message: 'only an administrator may filter by identity' }],
      });
    }

    const createdFrom = parseInstant(query.createdFrom, 'createdFrom');
    const createdTo = parseInstant(query.createdTo, 'createdTo');
    const edFrom = parseInstant(query.estimatedDeliveryFrom, 'estimatedDeliveryFrom');
    const edTo = parseInstant(query.estimatedDeliveryTo, 'estimatedDeliveryTo');
    assertRange(createdFrom, createdTo, 'createdFrom', 'createdTo');
    assertRange(edFrom, edTo, 'estimatedDeliveryFrom', 'estimatedDeliveryTo');

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const sortOrder = query.sortOrder ?? 'desc';
    const sortBy = query.sortBy ?? 'createdAt';

    const where: Prisma.ShipmentWhereInput = {};
    const { customerId, courierId } = await this.scope.profileIds(userId, role);

    if (role === 'CUSTOMER') {
      // A customer without a profile can own no shipment.
      where.customerId = customerId ?? '00000000-0000-4000-8000-000000000000';
    } else if (role === 'COURIER') {
      where.assignments = {
        some: { courierId: courierId ?? '00000000-0000-4000-8000-000000000000' },
      };
    }

    if (query.status) where.status = query.status;
    if (query.serviceLevel) where.serviceLevel = query.serviceLevel;
    if (query.trackingNumber) where.trackingNumber = query.trackingNumber;
    if (createdFrom || createdTo) {
      where.createdAt = {
        ...(createdFrom ? { gte: createdFrom } : {}),
        ...(createdTo ? { lte: createdTo } : {}),
      };
    }
    if (edFrom || edTo) {
      where.estimatedDeliveryAt = {
        ...(edFrom ? { gte: edFrom } : {}),
        ...(edTo ? { lte: edTo } : {}),
      };
    }
    if (role === 'ADMIN') {
      if (query.customerId) where.customerId = query.customerId;
      if (query.courierId) {
        where.assignments = { some: { courierId: query.courierId } };
      }
    }

    const orderBy: Prisma.ShipmentOrderByWithRelationInput[] = [
      { [sortBy]: sortOrder } as Prisma.ShipmentOrderByWithRelationInput,
      { id: sortOrder },
    ];

    const [total, rows] = await Promise.all([
      this.prisma.shipment.count({ where }),
      this.prisma.shipment.findMany({
        where,
        include: SHIPMENT_DETAIL_INCLUDE,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return new PaginatedResult(
      rows.map(toShipmentSummaryView),
      buildPaginationMeta(page, limit, total),
    );
  }

  /** Scoped detail. Address disclosure depends on the caller's relationship. */
  async getById(shipmentId: string, userId: string, role: Role): Promise<ShipmentDetailView> {
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    const disclosure = this.scope.assertReadable(facts, role);
    const shipment = await this.prisma.shipment.findUniqueOrThrow({
      where: { id: shipmentId },
      include: SHIPMENT_DETAIL_INCLUDE,
    });
    return toShipmentDetailView(shipment, disclosure);
  }

  /** Unpaginated tracking timeline ordered by sequence asc (5.2.13–5.2.15). */
  async timeline(shipmentId: string, userId: string, role: Role): Promise<TrackingTimelineView> {
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    this.scope.assertReadable(facts, role);
    const includeInternal = this.scope.canSeeInternalEvents(facts, role);

    const [shipment, events] = await Promise.all([
      this.prisma.shipment.findUniqueOrThrow({
        where: { id: shipmentId },
        include: SHIPMENT_DETAIL_INCLUDE,
      }),
      this.prisma.deliveryEvent.findMany({
        where: {
          shipmentId,
          ...(includeInternal ? {} : { visibility: 'PUBLIC' }),
        },
        orderBy: { sequence: 'asc' },
      }),
    ]);

    return toTrackingTimelineView(shipment, events);
  }
}

interface AddressInput {
  contactName: string;
  contactPhone: string;
  line1: string;
  line2?: string | null;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  countryCode: string;
  instructions?: string | null;
}

function addressCreateData(address: AddressInput, kind: 'PICKUP' | 'DELIVERY') {
  return {
    kind,
    contactName: address.contactName,
    contactPhone: address.contactPhone,
    line1: address.line1,
    line2: address.line2 ?? null,
    city: address.city,
    stateOrProvince: address.stateOrProvince,
    postalCode: address.postalCode,
    countryCode: address.countryCode,
    instructions: address.instructions ?? null,
  };
}

function addressUpdateData(address: AddressInput) {
  return {
    contactName: address.contactName,
    contactPhone: address.contactPhone,
    line1: address.line1,
    line2: address.line2 ?? null,
    city: address.city,
    stateOrProvince: address.stateOrProvince,
    postalCode: address.postalCode,
    countryCode: address.countryCode,
    instructions: address.instructions ?? null,
  };
}

function addressOf(addresses: AddressInput[] & { kind?: string }[], kind: string): AddressInput {
  const found = (addresses as Array<AddressInput & { kind: string }>).find(
    (candidate) => candidate.kind === kind,
  );
  if (!found) {
    throw new ApplicationError('INTERNAL_ERROR', 'Shipment address is missing');
  }
  return found;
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

function assertRange(
  from: Date | undefined,
  to: Date | undefined,
  fromField: string,
  toField: string,
): void {
  if (from && to && from.getTime() > to.getTime()) {
    throw new ApplicationError('VALIDATION_ERROR', 'Invalid date range', {
      details: [{ field: fromField, message: `must not be later than ${toField}` }],
    });
  }
}
