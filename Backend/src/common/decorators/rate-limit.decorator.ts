import { SetMetadata } from '@nestjs/common';

/** An endpoint-specific rolling rate limit (Requirement 3.3.20). */
export interface EndpointRateLimit {
  readonly limit: number;
  readonly windowSeconds: number;
}

export const ENDPOINT_RATE_LIMIT = 'orbit:endpointRateLimit';

/**
 * Declares an endpoint-specific limit that is enforced before the default
 * per-user / per-IP limit (Requirement 3.3.20). Lower, route-local limits (for
 * example on login) are applied first by the DefaultRateLimitGuard.
 */
export const RateLimit = (limit: number, windowSeconds: number): MethodDecorator & ClassDecorator =>
  SetMetadata(ENDPOINT_RATE_LIMIT, { limit, windowSeconds });
