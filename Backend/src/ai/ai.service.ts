import { Inject, Injectable } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { PrismaService } from '../persistence/prisma.service';
import { AuditWriter } from '../audit/audit.writer';
import { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import {
  AiShipmentContext,
  AiSummaryView,
  buildPrompt,
  DEFAULT_SUMMARY_INSTRUCTION,
} from './ai-context.policy';
import { OllamaClient, OllamaFailureReason } from './ollama.client';

/**
 * Optional AI shipment summary (Requirement 12.1). AI availability is never a
 * core dependency: when the feature is disabled the endpoint short-circuits
 * before any query and the rest of the system is unaffected.
 */
@Injectable()
export class AiService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    private readonly prisma: PrismaService,
    private readonly scope: ShipmentScopeResolver,
    private readonly audit: AuditWriter,
    private readonly ollama: OllamaClient,
  ) {}

  /** True when the feature is fully configured (Requirement 12.1.4). */
  get enabled(): boolean {
    const { enabled, baseUrl, model } = this.config.ollama;
    return enabled && baseUrl !== undefined && model !== undefined;
  }

  async summarize(
    shipmentId: string,
    question: string | undefined,
    userId: string,
    role: Role,
    ctx: RequestContext,
  ): Promise<AiSummaryView> {
    // Disabled short-circuit happens before any shipment query, audit write,
    // or outbound request (Requirement 12.1.4).
    if (!this.enabled) {
      throw new ApplicationError('FEATURE_DISABLED', 'AI summary is not enabled');
    }

    // Role and resource scope are authorized before model context is built or
    // Ollama is contacted (Requirements 12.1.7, 12.1.9).
    const facts = await this.scope.factsFor(shipmentId, userId, role);
    this.scope.assertReadable(facts, role);
    const includeInternal = this.scope.canSeeInternalEvents(facts, role);

    const context = await this.loadContext(shipmentId, includeInternal);
    const prompt = buildPrompt(context, question ?? DEFAULT_SUMMARY_INSTRUCTION);
    const outcome = await this.ollama.generate(prompt);

    // Exactly one sanitized audit record commits before the response is
    // produced, for both outcomes (Requirements 12.1.27, 12.1.28, 12.1.30).
    try {
      await this.recordInvocation(
        shipmentId,
        userId,
        ctx,
        outcome.ok ? 'success' : 'unavailable',
        outcome.ok ? undefined : outcome.reason,
        question !== undefined,
      );
    } catch {
      // The audit transaction rolled back, so no answer may be returned
      // (Requirement 12.1.29).
      throw new ApplicationError('INTERNAL_ERROR', 'AI invocation could not be recorded');
    }

    if (!outcome.ok) {
      throw new ApplicationError('AI_UNAVAILABLE', 'AI summary is temporarily unavailable');
    }

    return {
      answer: outcome.answer,
      generatedAt: this.clock.now().toISOString(),
      model: this.config.ollama.model ?? '',
    };
  }

  /** Select exactly the allowlisted context inputs (Requirements 12.1.18–12.1.22). */
  private async loadContext(
    shipmentId: string,
    includeInternal: boolean,
  ): Promise<AiShipmentContext> {
    const visibilities = includeInternal
      ? (['PUBLIC', 'INTERNAL'] as const)
      : (['PUBLIC'] as const);

    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      select: {
        status: true,
        serviceLevel: true,
        estimatedDeliveryAt: true,
        addresses: {
          select: { kind: true, city: true, stateOrProvince: true, countryCode: true },
        },
        deliveryEvents: {
          where: { visibility: { in: [...visibilities] } },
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
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    const origin = shipment.addresses.find((row) => row.kind === 'PICKUP');
    const destination = shipment.addresses.find((row) => row.kind === 'DELIVERY');
    if (!origin || !destination) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Shipment not found');
    }

    return {
      status: shipment.status,
      serviceLevel: shipment.serviceLevel,
      origin: {
        city: origin.city,
        stateOrProvince: origin.stateOrProvince,
        countryCode: origin.countryCode,
      },
      destination: {
        city: destination.city,
        stateOrProvince: destination.stateOrProvince,
        countryCode: destination.countryCode,
      },
      estimatedDeliveryAt: shipment.estimatedDeliveryAt?.toISOString() ?? null,
      events: shipment.deliveryEvents.map((event) => ({
        type: event.type,
        toStatus: event.toStatus,
        description: event.description,
        locationText: event.locationText,
        occurredAt: event.occurredAt.toISOString(),
      })),
    };
  }

  /**
   * Persist one sanitized invocation record. It carries no prompt text, model
   * context, answer, credential, endpoint detail, or PII (12.1.30, 12.1.32).
   */
  private async recordInvocation(
    shipmentId: string,
    userId: string,
    ctx: RequestContext,
    outcome: 'success' | 'unavailable',
    reason: OllamaFailureReason | undefined,
    questionProvided: boolean,
  ): Promise<void> {
    await this.runner.run<null>(async (tx) => {
      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'ai.summary',
        entityType: 'Shipment',
        entityId: shipmentId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: {
          outcome,
          questionProvided,
          ...(reason ? { reason } : {}),
        },
      });
      return { value: null, realtime: [] };
    });
  }
}
