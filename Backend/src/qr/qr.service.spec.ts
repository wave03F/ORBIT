import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { QrService } from './qr.service';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../persistence/prisma.service';
import type { AuditWriter } from '../audit/audit.writer';
import type { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import { ApplicationError } from '../common/errors/application-error';
import type { RequestContext } from '../common/contracts/request-context';

const BASE = 'https://track.orbit.test';
const TRACKING = 'ORB-ABC123XYZ789';
const SHIPMENT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

const ctx: RequestContext = {
  requestId: 'req-qr-1',
  receivedAt: new Date('2026-07-01T00:00:00.000Z'),
  sourceIp: '203.0.113.9',
  userAgent: 'jest',
  method: 'POST',
  path: '/api/v1/qr/resolve',
  principal: null,
};

/** Decode a PNG QR image back to its payload entirely in-process. */
function decodePng(body: Buffer): string | null {
  const png = PNG.sync.read(body);
  const result = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return result?.data ?? null;
}

function shipmentRow() {
  return {
    id: SHIPMENT,
    trackingNumber: TRACKING,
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
    addresses: [addressRow('PICKUP'), addressRow('DELIVERY')],
  };
}

function addressRow(kind: 'PICKUP' | 'DELIVERY') {
  return {
    id: `address-${kind}`,
    shipmentId: SHIPMENT,
    kind,
    contactName: 'Contact Name',
    contactPhone: '+15550000001',
    line1: '1 Example Street',
    line2: null,
    city: 'Bangkok',
    stateOrProvince: 'Bangkok',
    postalCode: '10110',
    countryCode: 'TH',
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    updatedAt: new Date('2026-06-01T00:00:00.000Z'),
  };
}

function harness() {
  const config = {
    publicTracking: {
      baseUrl: BASE,
      approximateLocationEnabled: false,
      delayMinutes: 15,
      decimalPlaces: 2,
    },
  } as unknown as AppConfig;

  const tx = {} as PrismaTransaction;
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };

  const prisma = {
    shipment: { findUnique: jest.fn() },
    assignment: { count: jest.fn().mockResolvedValue(0) },
  };
  const scope = {
    factsFor: jest.fn().mockResolvedValue({ exists: true }),
    assertMutable: jest.fn(),
    profileIds: jest.fn().mockResolvedValue({ customerId: null, courierId: 'courier-1' }),
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };

  const service = new QrService(
    config,
    runner,
    prisma as unknown as PrismaService,
    scope as unknown as ShipmentScopeResolver,
    audit as unknown as AuditWriter,
  );
  return { service, prisma, scope, audit };
}

describe('QrService.generate', () => {
  it('returns a PNG that decodes to exactly the canonical payload', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue({ trackingNumber: TRACKING });
    const image = await h.service.generate(SHIPMENT, USER, 'ADMIN');
    expect(image.contentType).toBe('image/png');
    // PNG signature.
    expect(image.body.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(decodePng(image.body)).toBe(`${BASE}/${TRACKING}`);
  });

  it('decodes to a payload with no internal UUID or PII', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue({ trackingNumber: TRACKING });
    const image = await h.service.generate(SHIPMENT, USER, 'ADMIN');
    const decoded = decodePng(image.body) ?? '';
    expect(decoded).not.toContain(SHIPMENT);
    expect(decoded).not.toContain(USER);
    expect(decoded).not.toMatch(/@/);
  });

  it('enforces the owner / active-courier / ADMIN scope before reading', async () => {
    const h = harness();
    h.scope.assertMutable.mockImplementation(() => {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    });
    await expect(h.service.generate(SHIPMENT, USER, 'CUSTOMER')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
    expect(h.prisma.shipment.findUnique).not.toHaveBeenCalled();
  });

  it('404s when the shipment disappears after the scope check', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(null);
    await expect(h.service.generate(SHIPMENT, USER, 'ADMIN')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('writes no audit record and no domain record', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue({ trackingNumber: TRACKING });
    await h.service.generate(SHIPMENT, USER, 'ADMIN');
    expect(h.audit.append).not.toHaveBeenCalled();
  });

  it('makes zero DNS or HTTP calls during generation', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue({ trackingNumber: TRACKING });
    const lookup = jest.spyOn(dns, 'lookup');
    const resolve4 = jest.spyOn(dns, 'resolve4');
    const httpGet = jest.spyOn(http, 'request');
    const httpsGet = jest.spyOn(https, 'request');
    try {
      await h.service.generate(SHIPMENT, USER, 'ADMIN');
      expect(lookup).not.toHaveBeenCalled();
      expect(resolve4).not.toHaveBeenCalled();
      expect(httpGet).not.toHaveBeenCalled();
      expect(httpsGet).not.toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
      resolve4.mockRestore();
      httpGet.mockRestore();
      httpsGet.mockRestore();
    }
  });
});

describe('QrService.resolve', () => {
  it('returns the shipment summary and appends exactly one sanitized audit', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const view = await h.service.resolve(`${BASE}/${TRACKING}`, USER, 'ADMIN', ctx);
    expect(view.trackingNumber).toBe(TRACKING);
    expect(h.audit.append).toHaveBeenCalledTimes(1);
    const command = h.audit.append.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(command.action).toBe('qr.resolve');
    expect(command.entityType).toBe('Shipment');
    expect(command.entityId).toBe(SHIPMENT);
    expect(command.actorUserId).toBe(USER);
    expect(command.requestId).toBe(ctx.requestId);
    // The supplied payload is never stored.
    expect(JSON.stringify(command)).not.toContain(TRACKING);
  });

  it('looks up the shipment by tracking number only', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    await h.service.resolve(`${BASE}/${TRACKING}`, USER, 'ADMIN', ctx);
    const args = h.prisma.shipment.findUnique.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(args.where).toEqual({ trackingNumber: TRACKING });
  });

  it.each([
    `https://evil.test/${TRACKING}`,
    `${BASE}/${TRACKING}?a=1`,
    `${BASE}/${TRACKING}/`,
    `${BASE}/orb-abc123xyz789`,
    `${BASE}%2F${TRACKING}`,
    'javascript:alert(1)',
    `${BASE}/ORB-SHORT`,
  ])('rejects the noncanonical payload %s with no query', async (payload) => {
    const h = harness();
    await expect(h.service.resolve(payload, USER, 'ADMIN', ctx)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(h.prisma.shipment.findUnique).not.toHaveBeenCalled();
    expect(h.audit.append).not.toHaveBeenCalled();
  });

  it('404s for a canonical payload with no shipment', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(null);
    await expect(
      h.service.resolve(`${BASE}/${TRACKING}`, USER, 'ADMIN', ctx),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(h.audit.append).not.toHaveBeenCalled();
  });

  it('allows a courier on the active assignment', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.count.mockResolvedValue(1);
    const view = await h.service.resolve(`${BASE}/${TRACKING}`, USER, 'COURIER', ctx);
    expect(view.trackingNumber).toBe(TRACKING);
  });

  it('404s for a courier without an active assignment and writes no audit', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.count.mockResolvedValue(0);
    await expect(
      h.service.resolve(`${BASE}/${TRACKING}`, USER, 'COURIER', ctx),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(h.audit.append).not.toHaveBeenCalled();
  });

  it('404s for a courier with no courier profile', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.scope.profileIds.mockResolvedValue({ customerId: null, courierId: null });
    await expect(
      h.service.resolve(`${BASE}/${TRACKING}`, USER, 'COURIER', ctx),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(h.prisma.assignment.count).not.toHaveBeenCalled();
  });

  it('returns no summary when the audit write fails', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.audit.append.mockRejectedValue(new Error('audit down'));
    await expect(h.service.resolve(`${BASE}/${TRACKING}`, USER, 'ADMIN', ctx)).rejects.toThrow();
  });

  it('makes zero DNS or HTTP calls during resolution', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const lookup = jest.spyOn(dns, 'lookup');
    const httpsReq = jest.spyOn(https, 'request');
    try {
      await h.service.resolve(`${BASE}/${TRACKING}`, USER, 'ADMIN', ctx);
      expect(lookup).not.toHaveBeenCalled();
      expect(httpsReq).not.toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
      httpsReq.mockRestore();
    }
  });
});
