import { Inject, Injectable } from '@nestjs/common';
import { toDataURL } from 'qrcode';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { PrismaService } from '../persistence/prisma.service';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import { ShipmentSummaryView, toShipmentSummaryView } from '../shipments/views/shipment-views';
import { canonicalQrPayload, extractCanonicalTrackingNumber } from './qr-payload.policy';
import type { Role } from '@prisma/client';

const SHIPMENT_DETAIL_INCLUDE = {
  addresses: true,
  currentCourier: { include: { user: true } },
} as const;

/** The PNG produced for a shipment QR response (Requirement 10.1.1). */
export interface QrImage {
  readonly body: Buffer;
  readonly contentType: 'image/png';
}

/**
 * Local QR generation and controlled resolution (Requirement 10.1). Every
 * operation is read-only with respect to domain state and performs zero DNS
 * lookups, HTTP requests, redirects, or external provider calls.
 */
@Injectable()
export class QrService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    private readonly prisma: PrismaService,
    private readonly scope: ShipmentScopeResolver,
    private readonly audit: AuditWriter,
  ) {}

  /**
   * Generate the shipment QR image for the owner, the courier on the active
   * assignment, or an ADMIN. Executes zero database writes (10.1.1, 10.1.7).
   */
  async generate(shipmentId: string, userId: string, role: Role): Promise<QrImage> {
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    // Owner, active-assignment courier, or ADMIN; anything else is a
    // non-disclosing 404 (Requirement 10.1.9).
    this.scope.assertMutable(facts, role);

    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      select: { trackingNumber: true },
    });
    if (!shipment) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    const payload = canonicalQrPayload(this.config.publicTracking.baseUrl, shipment.trackingNumber);
    return { body: await encodePng(payload), contentType: 'image/png' };
  }

  /**
   * Resolve a canonical QR payload to a shipment summary. ADMIN sees any
   * shipment; a COURIER sees only a shipment on its active assignment. The
   * access audit commits before the response is produced (10.1.14-10.1.16).
   */
  async resolve(
    payload: string,
    userId: string,
    role: Role,
    ctx: RequestContext,
  ): Promise<ShipmentSummaryView> {
    // Parsing is local and byte-for-byte; a noncanonical payload never reaches
    // a shipment query (Requirements 10.1.12, 10.1.13, 10.1.17).
    const trackingNumber = extractCanonicalTrackingNumber(
      this.config.publicTracking.baseUrl,
      payload,
    );
    if (trackingNumber === null) {
      throw new ApplicationError('VALIDATION_ERROR', 'QR payload is not a canonical ORBIT payload');
    }

    const shipment = await this.prisma.shipment.findUnique({
      where: { trackingNumber },
      include: SHIPMENT_DETAIL_INCLUDE,
    });
    if (!shipment) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    if (role === 'COURIER') {
      const { courierId } = await this.scope.profileIds(userId, role);
      const active =
        courierId === null
          ? 0
          : await this.prisma.assignment.count({
              where: { shipmentId: shipment.id, courierId, endedAt: null },
            });
      if (active === 0) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
      }
    }

    // Exactly one sanitized audit record, derived from server-controlled
    // values only; the supplied payload is never stored (10.1.15, 10.1.16).
    await this.runner.run<null>(async (tx) => {
      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'qr.resolve',
        entityType: 'Shipment',
        entityId: shipment.id,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { outcome: 'resolved' },
      });
      return { value: null, realtime: [] };
    });

    return toShipmentSummaryView(shipment);
  }
}

/**
 * Encode the payload to a PNG entirely in-process. `qrcode` writes a base64
 * data URL, which is decoded to the raw PNG bytes with no network access.
 */
async function encodePng(payload: string): Promise<Buffer> {
  const dataUrl = await toDataURL(payload, {
    errorCorrectionLevel: 'M',
    type: 'image/png',
    margin: 2,
    scale: 6,
  });
  const marker = 'base64,';
  const index = dataUrl.indexOf(marker);
  if (index < 0) {
    throw new Error('QR encoder returned an unexpected payload');
  }
  return Buffer.from(dataUrl.slice(index + marker.length), 'base64');
}
