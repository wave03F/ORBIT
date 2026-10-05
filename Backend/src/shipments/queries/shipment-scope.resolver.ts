import { Injectable } from '@nestjs/common';
import { ApplicationError } from '../../common/errors/application-error';
import type { Role } from '../../common/contracts/request-context';
import { PrismaService } from '../../persistence/prisma.service';

/** Facts about one principal's relationship to one shipment. */
export interface ShipmentScopeFacts {
  readonly exists: boolean;
  readonly shipmentId: string;
  readonly customerId: string | null;
  /** The authenticated principal's Customer_Record id, when it has one. */
  readonly ownCustomerId: string | null;
  /** The authenticated principal's Courier_Record id, when it has one. */
  readonly ownCourierId: string | null;
  readonly isOwner: boolean;
  readonly hasActiveAssignment: boolean;
  readonly hasHistoricalAssignment: boolean;
}

/**
 * Resolves shipment Resource_Scope facts for a principal and converts them into
 * read/mutate decisions. Out-of-scope individual resources surface as
 * deliberately non-disclosing RESOURCE_NOT_FOUND (Requirement 5.2.17).
 */
@Injectable()
export class ShipmentScopeResolver {
  constructor(private readonly prisma: PrismaService) {}

  /** Look up the principal's profile ids once per request. */
  async profileIds(
    userId: string,
    role: Role,
  ): Promise<{ customerId: string | null; courierId: string | null }> {
    if (role === 'CUSTOMER') {
      const customer = await this.prisma.customer.findUnique({
        where: { userId },
        select: { id: true },
      });
      return { customerId: customer?.id ?? null, courierId: null };
    }
    if (role === 'COURIER') {
      const courier = await this.prisma.courier.findUnique({
        where: { userId },
        select: { id: true },
      });
      return { customerId: null, courierId: courier?.id ?? null };
    }
    return { customerId: null, courierId: null };
  }

  async factsFor(shipmentId: string, userId: string, role: Role): Promise<ShipmentScopeFacts> {
    const { customerId, courierId } = await this.profileIds(userId, role);
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      select: { id: true, customerId: true },
    });

    if (!shipment) {
      return {
        exists: false,
        shipmentId,
        customerId: null,
        ownCustomerId: customerId,
        ownCourierId: courierId,
        isOwner: false,
        hasActiveAssignment: false,
        hasHistoricalAssignment: false,
      };
    }

    let hasActive = false;
    let hasHistorical = false;
    if (courierId) {
      const [active, historical] = await Promise.all([
        this.prisma.assignment.count({
          where: { shipmentId, courierId, endedAt: null },
        }),
        this.prisma.assignment.count({
          where: { shipmentId, courierId, endedAt: { not: null } },
        }),
      ]);
      hasActive = active > 0;
      hasHistorical = historical > 0;
    }

    return {
      exists: true,
      shipmentId,
      customerId: shipment.customerId,
      ownCustomerId: customerId,
      ownCourierId: courierId,
      isOwner: customerId !== null && shipment.customerId === customerId,
      hasActiveAssignment: hasActive,
      hasHistoricalAssignment: hasHistorical,
    };
  }

  /**
   * Read scope: owner, any assigned courier (active or historical), or ADMIN.
   * Returns the address disclosure level that the detail view must apply.
   */
  assertReadable(facts: ShipmentScopeFacts, role: Role): 'FULL' | 'LOCALITY' {
    if (!facts.exists) {
      throw notFound();
    }
    if (role === 'ADMIN') {
      return 'FULL';
    }
    if (role === 'CUSTOMER') {
      if (!facts.isOwner) {
        throw notFound();
      }
      return 'FULL';
    }
    // COURIER
    if (facts.hasActiveAssignment) {
      return 'FULL';
    }
    if (facts.hasHistoricalAssignment) {
      return 'LOCALITY';
    }
    throw notFound();
  }

  /**
   * Mutation scope for lifecycle operations: owner, the active-assignment
   * courier, or ADMIN. Anything else is non-disclosing 404 (Requirement 5.3.3).
   */
  assertMutable(facts: ShipmentScopeFacts, role: Role): void {
    if (!facts.exists) {
      throw notFound();
    }
    if (role === 'ADMIN') {
      return;
    }
    if (role === 'CUSTOMER' && facts.isOwner) {
      return;
    }
    if (role === 'COURIER' && facts.hasActiveAssignment) {
      return;
    }
    throw notFound();
  }

  /** PUBLIC+INTERNAL visibility for ADMIN and any assigned courier (5.2.15). */
  canSeeInternalEvents(facts: ShipmentScopeFacts, role: Role): boolean {
    if (role === 'ADMIN') {
      return true;
    }
    return role === 'COURIER' && (facts.hasActiveAssignment || facts.hasHistoricalAssignment);
  }
}

function notFound(): ApplicationError {
  return new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
}
