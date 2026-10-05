import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApplicationError } from '../errors/application-error';
import { CLOCK } from '../ports/clock.port';
import type { Clock } from '../ports/clock.port';
import { SLIDING_WINDOW_LIMITER } from '../ports/rate-limiter.port';
import type { Admission, SlidingWindowLimiter } from '../ports/rate-limiter.port';
import { ENDPOINT_RATE_LIMIT, EndpointRateLimit } from '../decorators/rate-limit.decorator';

/** Default authenticated limit: 300 requests / 300 s (Requirement 3.3.16–3.3.17). */
const AUTHENTICATED_LIMIT = 300;
/** Default unauthenticated limit: 100 requests / 300 s (Requirement 3.3.18–3.3.19). */
const UNAUTHENTICATED_LIMIT = 100;
const DEFAULT_WINDOW_MS = 300_000;

/**
 * Applies rolling default rate limits plus any endpoint-specific limit
 * (Requirements 3.3.16–3.3.20). An endpoint-specific limit is checked first so
 * a lower route-local cap is enforced before the default. Authenticated
 * requests are keyed by user id; otherwise by source IP. Runs last among the
 * global guards so the principal is already resolved.
 */
@Injectable()
export class DefaultRateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SLIDING_WINDOW_LIMITER)
    private readonly limiter: SlidingWindowLimiter<string>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    const nowMs = this.clock.now().getTime();
    const principal = request.orbitContext?.principal ?? null;
    const sourceIp = request.orbitContext?.sourceIp ?? request.ip ?? 'unknown';

    // Endpoint-specific limit first (Requirement 3.3.20).
    const endpoint = this.reflector.getAllAndOverride<EndpointRateLimit | undefined>(
      ENDPOINT_RATE_LIMIT,
      [context.getHandler(), context.getClass()],
    );
    if (endpoint) {
      const key = principal
        ? `endpoint:${this.routeKey(context)}:user:${principal.userId}`
        : `endpoint:${this.routeKey(context)}:ip:${sourceIp}`;
      this.enforce(this.limiter.admit(key, nowMs, endpoint.limit, endpoint.windowSeconds * 1000));
    }

    // Default limit, keyed by principal when authenticated, else by IP.
    if (principal) {
      const key = `default:user:${principal.userId}`;
      this.enforce(this.limiter.admit(key, nowMs, AUTHENTICATED_LIMIT, DEFAULT_WINDOW_MS));
    } else {
      const key = `default:ip:${sourceIp}`;
      this.enforce(this.limiter.admit(key, nowMs, UNAUTHENTICATED_LIMIT, DEFAULT_WINDOW_MS));
    }
    return true;
  }

  private routeKey(context: ExecutionContext): string {
    return `${context.getClass().name}.${context.getHandler().name}`;
  }

  private enforce(admission: Admission): void {
    if (!admission.allowed) {
      throw new ApplicationError('RATE_LIMITED', 'Too many requests', {
        retryAfterSeconds: admission.retryAfterSeconds,
      });
    }
  }
}
