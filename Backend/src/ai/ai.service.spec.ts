import { AiService } from './ai.service';
import { OllamaClient } from './ollama.client';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../persistence/prisma.service';
import type { AuditWriter } from '../audit/audit.writer';
import type { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { Clock } from '../common/ports/clock.port';
import type { RequestContext } from '../common/contracts/request-context';
import { ApplicationError } from '../common/errors/application-error';

const NOW = new Date('2026-07-01T12:00:00.000Z');
const clock: Clock = { now: () => NOW, monotonicMilliseconds: () => 0 };
const SHIPMENT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

const ctx: RequestContext = {
  requestId: 'req-ai-1',
  receivedAt: NOW,
  sourceIp: '203.0.113.7',
  userAgent: 'jest',
  method: 'POST',
  path: `/api/v1/ai/shipments/${SHIPMENT}/summary`,
  principal: null,
};

function config(overrides: Partial<AppConfig['ollama']> = {}): AppConfig {
  return {
    ollama: {
      enabled: true,
      baseUrl: 'http://127.0.0.1:11434',
      model: 'llama3.2',
      timeoutMs: 1000,
      ...overrides,
    },
  } as unknown as AppConfig;
}

function shipmentRow() {
  return {
    status: 'IN_TRANSIT',
    serviceLevel: 'EXPRESS',
    estimatedDeliveryAt: null,
    addresses: [
      { kind: 'PICKUP', city: 'Austin', stateOrProvince: 'Texas', countryCode: 'US' },
      { kind: 'DELIVERY', city: 'Dallas', stateOrProvince: 'Texas', countryCode: 'US' },
    ],
    deliveryEvents: [
      {
        type: 'STATUS_CHANGE',
        toStatus: 'IN_TRANSIT',
        description: 'Departed facility',
        locationText: 'Austin',
        occurredAt: new Date('2026-06-30T06:00:00.000Z'),
      },
    ],
  };
}

function harness(cfg: AppConfig = config()) {
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work({} as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = { shipment: { findUnique: jest.fn().mockResolvedValue(shipmentRow()) } };
  const scope = {
    factsFor: jest.fn().mockResolvedValue({ exists: true }),
    assertReadable: jest.fn().mockReturnValue('FULL'),
    canSeeInternalEvents: jest.fn().mockReturnValue(false),
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const ollama = { generate: jest.fn().mockResolvedValue({ ok: true, answer: 'In transit.' }) };

  const service = new AiService(
    cfg,
    clock,
    runner,
    prisma as unknown as PrismaService,
    scope as unknown as ShipmentScopeResolver,
    audit as unknown as AuditWriter,
    ollama as unknown as OllamaClient,
  );
  return { service, prisma, scope, audit, ollama };
}

describe('AiService disabled behaviour', () => {
  it.each([
    ['enabled false', { enabled: false }],
    ['missing base URL', { baseUrl: undefined }],
    ['missing model', { model: undefined }],
  ])('404s FEATURE_DISABLED for %s with no query, audit, or request', async (_label, patch) => {
    const h = harness(config(patch));
    await expect(
      h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx),
    ).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    expect(h.scope.factsFor).not.toHaveBeenCalled();
    expect(h.prisma.shipment.findUnique).not.toHaveBeenCalled();
    expect(h.audit.append).not.toHaveBeenCalled();
    expect(h.ollama.generate).not.toHaveBeenCalled();
  });

  it('reports the enabled flag', () => {
    expect(harness(config()).service.enabled).toBe(true);
    expect(harness(config({ enabled: false })).service.enabled).toBe(false);
  });
});

describe('AiService authorization', () => {
  it('authorizes scope before building context or contacting Ollama', async () => {
    const h = harness();
    h.scope.assertReadable.mockImplementation(() => {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    });
    await expect(
      h.service.summarize(SHIPMENT, undefined, USER, 'CUSTOMER', ctx),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(h.prisma.shipment.findUnique).not.toHaveBeenCalled();
    expect(h.ollama.generate).not.toHaveBeenCalled();
    expect(h.audit.append).not.toHaveBeenCalled();
  });

  it('404s and sends nothing when the shipment vanishes after authorization', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(null);
    await expect(
      h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(h.ollama.generate).not.toHaveBeenCalled();
  });

  it('404s when a locality is missing', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue({ ...shipmentRow(), addresses: [] });
    await expect(
      h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(h.ollama.generate).not.toHaveBeenCalled();
  });
});

describe('AiService context visibility', () => {
  it('includes only PUBLIC events for the owner', async () => {
    const h = harness();
    h.scope.canSeeInternalEvents.mockReturnValue(false);
    await h.service.summarize(SHIPMENT, undefined, USER, 'CUSTOMER', ctx);
    const args = h.prisma.shipment.findUnique.mock.calls[0]?.[0] as {
      select: { deliveryEvents: { where: { visibility: { in: string[] } }; orderBy: unknown } };
    };
    expect(args.select.deliveryEvents.where.visibility.in).toEqual(['PUBLIC']);
    expect(args.select.deliveryEvents.orderBy).toEqual({ sequence: 'asc' });
  });

  it('includes PUBLIC and INTERNAL events for an ADMIN or assigned courier', async () => {
    const h = harness();
    h.scope.canSeeInternalEvents.mockReturnValue(true);
    await h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx);
    const args = h.prisma.shipment.findUnique.mock.calls[0]?.[0] as {
      select: { deliveryEvents: { where: { visibility: { in: string[] } } } };
    };
    expect(args.select.deliveryEvents.where.visibility.in).toEqual(['PUBLIC', 'INTERNAL']);
  });

  it('never selects a prohibited column', async () => {
    const h = harness();
    await h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx);
    const select = (h.prisma.shipment.findUnique.mock.calls[0]?.[0] as { select: object })
      .select as Record<string, unknown>;
    // Only the projected columns matter; `sequence` is legitimately used for
    // ordering but must never be selected into the context.
    const projected = JSON.stringify({
      top: Object.keys(select),
      addresses: (select.addresses as { select: object }).select,
      events: (select.deliveryEvents as { select: object }).select,
    });
    for (const forbidden of [
      'trackingNumber',
      'customerId',
      'line1',
      'postalCode',
      'contactName',
      'contactPhone',
      'packageDescription',
      'sequence',
      'fromStatus',
      'reasonCode',
      'actorUserId',
    ]) {
      expect(projected).not.toContain(forbidden);
    }
  });

  it('sends a prompt containing only allowlisted context values', async () => {
    const h = harness();
    await h.service.summarize(SHIPMENT, 'Where is it?', USER, 'ADMIN', ctx);
    const prompt = h.ollama.generate.mock.calls[0]?.[0] as string;
    expect(prompt).toContain('Austin');
    expect(prompt).toContain('Where is it?');
    expect(prompt).not.toContain(SHIPMENT);
    expect(prompt).not.toContain(USER);
    expect(prompt).not.toContain('ORB-');
  });

  it('uses the fixed instruction when the question is omitted', async () => {
    const h = harness();
    await h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx);
    const prompt = h.ollama.generate.mock.calls[0]?.[0] as string;
    expect(prompt).toContain('Summarize the delivery progress');
  });
});

describe('AiService outcomes and auditing', () => {
  it('returns exactly answer, generatedAt, and model on success', async () => {
    const h = harness();
    const view = await h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx);
    expect(Object.keys(view).sort()).toEqual(['answer', 'generatedAt', 'model']);
    expect(view.answer).toBe('In transit.');
    expect(view.model).toBe('llama3.2');
    expect(view.generatedAt).toBe(NOW.toISOString());
  });

  it('appends exactly one sanitized success audit before responding', async () => {
    const h = harness();
    await h.service.summarize(SHIPMENT, 'Secret question text', USER, 'ADMIN', ctx);
    expect(h.audit.append).toHaveBeenCalledTimes(1);
    const command = h.audit.append.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(command.action).toBe('ai.summary');
    expect(command.entityType).toBe('Shipment');
    expect(command.entityId).toBe(SHIPMENT);
    expect(command.actorUserId).toBe(USER);
    expect(command.afterState).toEqual({ outcome: 'success', questionProvided: true });
    const serialized = JSON.stringify(command.afterState);
    expect(serialized).not.toContain('Secret question text');
    expect(serialized).not.toContain('In transit.');
    expect(serialized).not.toContain('11434');
    expect(serialized).not.toContain('llama3.2');
  });

  it.each([
    'TIMEOUT',
    'TRANSPORT',
    'REDIRECT',
    'HTTP_STATUS',
    'MALFORMED',
    'INVALID_ANSWER',
  ] as const)('503s AI_UNAVAILABLE after auditing a %s failure', async (reason) => {
    const h = harness();
    h.ollama.generate.mockResolvedValue({ ok: false, reason });
    await expect(
      h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx),
    ).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(h.audit.append).toHaveBeenCalledTimes(1);
    const command = h.audit.append.mock.calls[0]?.[1] as {
      afterState: Record<string, unknown>;
    };
    expect(command.afterState.outcome).toBe('unavailable');
    expect(command.afterState.reason).toBe(reason);
  });

  it('500s and returns no answer when the audit write fails', async () => {
    const h = harness();
    h.audit.append.mockRejectedValue(new Error('audit down'));
    await expect(
      h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
  });

  it('makes at most one Ollama request per invocation', async () => {
    const h = harness();
    h.ollama.generate.mockResolvedValue({ ok: false, reason: 'TRANSPORT' });
    await expect(h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx)).rejects.toThrow();
    expect(h.ollama.generate).toHaveBeenCalledTimes(1);
  });

  it('performs no domain write for either outcome', async () => {
    for (const outcome of [
      { ok: true, answer: 'ok' },
      { ok: false, reason: 'TIMEOUT' as const },
    ]) {
      const h = harness();
      h.ollama.generate.mockResolvedValue(outcome);
      await h.service.summarize(SHIPMENT, undefined, USER, 'ADMIN', ctx).catch(() => undefined);
      // The only persistence call is the audit append.
      expect(Object.keys(h.prisma.shipment)).toEqual(['findUnique']);
      expect(h.audit.append).toHaveBeenCalledTimes(1);
    }
  });
});
