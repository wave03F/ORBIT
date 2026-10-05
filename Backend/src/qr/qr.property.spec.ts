import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import fc from 'fast-check';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { QrService } from './qr.service';
import {
  canonicalQrPayload,
  extractCanonicalTrackingNumber,
  MAX_QR_PAYLOAD_LENGTH,
} from './qr-payload.policy';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../persistence/prisma.service';
import type { AuditWriter } from '../audit/audit.writer';
import type { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { RequestContext } from '../common/contracts/request-context';

const SHIPMENT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

const ctx: RequestContext = {
  requestId: 'req-qr-prop',
  receivedAt: new Date('2026-07-01T00:00:00.000Z'),
  sourceIp: '203.0.113.9',
  userAgent: 'jest',
  method: 'POST',
  path: '/api/v1/qr/resolve',
  principal: null,
};

/** `ORB-` plus twelve uppercase alphanumeric characters. */
const trackingNumberArb = fc
  .array(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')), {
    minLength: 12,
    maxLength: 12,
  })
  .map((chars) => `ORB-${chars.join('')}`);

/** A normalized base URL: scheme, host, optional single path segment. */
const baseUrlArb = fc
  .tuple(
    fc.constantFrom('https', 'http'),
    fc
      .array(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')), {
        minLength: 3,
        maxLength: 18,
      })
      .map((c) => c.join('')),
    fc.option(
      fc
        .array(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz'.split('')), {
          minLength: 1,
          maxLength: 10,
        })
        .map((c) => c.join('')),
      { nil: undefined },
    ),
  )
  .map(([scheme, host, path]) =>
    path === undefined ? `${scheme}://${host}.test` : `${scheme}://${host}.test/${path}`,
  );

function decodePng(body: Buffer): string | null {
  const png = PNG.sync.read(body);
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data ?? null;
}

interface DomainSnapshot {
  readonly writes: number;
  readonly audits: number;
}

function harness(baseUrl: string, trackingNumber: string) {
  const config = {
    publicTracking: {
      baseUrl,
      approximateLocationEnabled: false,
      delayMinutes: 15,
      decimalPlaces: 2,
    },
  } as unknown as AppConfig;

  const snapshot: { writes: number; audits: number } = { writes: 0, audits: 0 };

  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work({} as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };

  const addresses = (['PICKUP', 'DELIVERY'] as const).map((kind) => ({
    id: `address-${kind}`,
    shipmentId: SHIPMENT,
    kind,
    contactName: 'Contact',
    contactPhone: '+15550000001',
    line1: '1 Example Street',
    line2: null,
    city: 'Bangkok',
    stateOrProvince: 'Bangkok',
    postalCode: '10110',
    countryCode: 'TH',
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    updatedAt: new Date('2026-06-01T00:00:00.000Z'),
  }));

  const row = {
    id: SHIPMENT,
    trackingNumber,
    status: 'CREATED' as const,
    serviceLevel: 'STANDARD' as const,
    version: 1,
    weightKg: null,
    declaredValue: null,
    packageDescription: 'box',
    estimatedDeliveryAt: null,
    confirmedAt: null,
    assignedAt: null,
    pickedUpAt: null,
    inTransitAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    deliveryFailedAt: null,
    cancelledAt: null,
    returnedAt: null,
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    updatedAt: new Date('2026-06-01T00:00:00.000Z'),
    customerId: 'customer-1',
    currentCourierId: null,
    currentCourier: null,
    addresses,
  };

  const prisma = {
    shipment: {
      findUnique: jest.fn(async (args: { select?: unknown }) =>
        args.select ? { trackingNumber } : row,
      ),
      update: jest.fn(async () => {
        snapshot.writes += 1;
        return row;
      }),
      updateMany: jest.fn(async () => {
        snapshot.writes += 1;
        return { count: 1 };
      }),
    },
    assignment: { count: jest.fn().mockResolvedValue(1) },
  };
  const scope = {
    factsFor: jest.fn().mockResolvedValue({ exists: true }),
    assertMutable: jest.fn(),
    profileIds: jest.fn().mockResolvedValue({ customerId: null, courierId: 'courier-1' }),
  };
  const audit = {
    append: jest.fn(async () => {
      snapshot.audits += 1;
    }),
  };

  const service = new QrService(
    config,
    runner,
    prisma as unknown as PrismaService,
    scope as unknown as ShipmentScopeResolver,
    audit as unknown as AuditWriter,
  );
  return { service, prisma, snapshot: (): DomainSnapshot => ({ ...snapshot }) };
}

describe('Feature: orbit-backend, Property 26: QR encode and canonical resolve round-trip', () => {
  it('recovers the same tracking number through encode, decode, and resolve', async () => {
    await fc.assert(
      fc.asyncProperty(baseUrlArb, trackingNumberArb, async (baseUrl, trackingNumber) => {
        const h = harness(baseUrl, trackingNumber);
        const before = h.snapshot();

        const image = await h.service.generate(SHIPMENT, USER, 'ADMIN');
        const decoded = decodePng(image.body);

        // The decoded payload is exactly the canonical payload.
        expect(decoded).toBe(canonicalQrPayload(baseUrl, trackingNumber));
        // The payload carries no internal identifier.
        expect(decoded).not.toContain(SHIPMENT);
        expect(decoded).not.toContain(USER);

        // An authorized resolve of the decoded payload recovers the shipment.
        const view = await h.service.resolve(decoded ?? '', USER, 'ADMIN', ctx);
        expect(view.trackingNumber).toBe(trackingNumber);

        // No domain record changed; exactly one audit record was appended.
        const after = h.snapshot();
        expect(after.writes).toBe(before.writes);
        expect(after.audits).toBe(before.audits + 1);
      }),
      { numRuns: 100 },
    );
  }, 180000);

  it('round-trips the pure payload functions for every generated input', () => {
    fc.assert(
      fc.property(baseUrlArb, trackingNumberArb, (baseUrl, trackingNumber) => {
        const payload = canonicalQrPayload(baseUrl, trackingNumber);
        expect(payload.length).toBeLessThanOrEqual(MAX_QR_PAYLOAD_LENGTH);
        expect(extractCanonicalTrackingNumber(baseUrl, payload)).toBe(trackingNumber);
      }),
      { numRuns: 500 },
    );
  });
});

describe('Feature: orbit-backend, Property 27: Noncanonical QR payloads never cause external action', () => {
  /** Mutations that make a canonical payload noncanonical. */
  const mutatorArb = fc.constantFrom<(base: string, tracking: string) => string>(
    (_b, t) => `https://attacker.test/${t}`,
    (b, t) => `${b}/${t}/`,
    (b, t) => `${b}/${t}?a=1`,
    (b, t) => `${b}/${t}#f`,
    (b, t) => `${b}/${t} `,
    (b, t) => ` ${b}/${t}`,
    (b, t) => `${b}/${t}\n`,
    (b, t) => `${b}/${t.toLowerCase()}`,
    (b, t) => `${b}//${t}`,
    (b, t) => `${b}${t}`,
    (b, t) => `${b}/extra/${t}`,
    (b, t) => `${b}%2F${t}`,
    (b, t) => `${b}/${t.replace('-', '%2D')}`,
    (b, t) => `${b}/${t}${t}`,
    (b, t) => `${b}/${t.slice(0, -1)}`,
    (b, t) => `${b}/${t}X`,
    (_b, t) => `javascript:void('${t}')`,
    (_b, t) => `data:text/plain,${t}`,
    (_b, t) => `/${t}`,
    (_b, t) => t,
    (b) => b,
    (b, t) => `${b.toUpperCase()}/${t}`,
    (b, t) => `${b}/${'A'.repeat(MAX_QR_PAYLOAD_LENGTH)}${t}`,
  );

  it('rejects every noncanonical payload with no query, write, audit, or outbound call', async () => {
    const lookup = jest.spyOn(dns, 'lookup');
    const resolve4 = jest.spyOn(dns, 'resolve4');
    const httpRequest = jest.spyOn(http, 'request');
    const httpsRequest = jest.spyOn(https, 'request');
    try {
      await fc.assert(
        fc.asyncProperty(
          baseUrlArb,
          trackingNumberArb,
          mutatorArb,
          async (baseUrl, trackingNumber, mutate) => {
            const payload = mutate(baseUrl, trackingNumber);
            // Skip the rare case where a mutation is still canonical.
            fc.pre(payload !== canonicalQrPayload(baseUrl, trackingNumber));

            const h = harness(baseUrl, trackingNumber);
            const before = h.snapshot();

            await expect(h.service.resolve(payload, USER, 'ADMIN', ctx)).rejects.toMatchObject({
              code: 'VALIDATION_ERROR',
            });

            // No shipment query, no write, no audit, no outbound call.
            expect(h.prisma.shipment.findUnique).not.toHaveBeenCalled();
            const after = h.snapshot();
            expect(after).toEqual(before);
            expect(lookup).not.toHaveBeenCalled();
            expect(resolve4).not.toHaveBeenCalled();
            expect(httpRequest).not.toHaveBeenCalled();
            expect(httpsRequest).not.toHaveBeenCalled();
          },
        ),
        { numRuns: 300 },
      );
    } finally {
      lookup.mockRestore();
      resolve4.mockRestore();
      httpRequest.mockRestore();
      httpsRequest.mockRestore();
    }
  }, 120000);

  it('rejects arbitrary unstructured strings that are not the canonical payload', () => {
    fc.assert(
      fc.property(baseUrlArb, fc.string({ maxLength: 120 }), (baseUrl, raw) => {
        const extracted = extractCanonicalTrackingNumber(baseUrl, raw);
        if (extracted !== null) {
          // The only accepted form is the exact canonical payload.
          expect(raw).toBe(canonicalQrPayload(baseUrl, extracted));
        }
      }),
      { numRuns: 500 },
    );
  });
});
