import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DefaultRateLimitGuard } from './default-rate-limit.guard';
import { ApplicationError } from '../errors/application-error';
import type { Clock } from '../ports/clock.port';
import type { Admission, SlidingWindowLimiter } from '../ports/rate-limiter.port';
import type { EndpointRateLimit } from '../decorators/rate-limit.decorator';
import type { AuthPrincipal, RequestContext } from '../contracts/request-context';

const ALLOW: Admission = { allowed: true };
const DENY: Admission = { allowed: false, retryAfterSeconds: 42 };

function fixedClock(ms: number): Clock {
  return {
    now: () => new Date(ms),
    monotonicMilliseconds: () => ms,
  };
}

function reflectorReturning(endpoint: EndpointRateLimit | undefined): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(endpoint),
  } as unknown as Reflector;
}

interface AdmitCall {
  key: string;
  nowMs: number;
  limit: number;
  windowMs: number;
}

function recordingLimiter(admitResults: Admission[]): {
  limiter: SlidingWindowLimiter<string>;
  calls: AdmitCall[];
} {
  const calls: AdmitCall[] = [];
  let index = 0;
  const limiter: SlidingWindowLimiter<string> = {
    admit: (key, nowMs, limit, windowMs) => {
      calls.push({ key, nowMs, limit, windowMs });
      const result = admitResults[index] ?? ALLOW;
      index += 1;
      return result;
    },
    inspect: () => ALLOW,
    clear: () => undefined,
  };
  return { limiter, calls };
}

function principal(userId: string): AuthPrincipal {
  return {
    userId,
    role: 'CUSTOMER',
    tokenVersion: 1,
    accessJti: 'jti',
    expiresAtEpochSeconds: 9999,
  };
}

function httpContext(
  request: Partial<Request>,
  className = 'TestController',
  handlerName = 'handle',
  type: 'http' | 'ws' = 'http',
): ExecutionContext {
  const handler = { [handlerName]: function () {} }[handlerName] as () => void;
  const klass = { [className]: class {} }[className] as new () => unknown;
  return {
    getType: () => type,
    getHandler: () => handler,
    getClass: () => klass,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function requestWith(overrides: Partial<RequestContext> & { ip?: string }): Partial<Request> {
  const { ip, ...ctx } = overrides;
  return {
    ip,
    orbitContext: {
      requestId: 'r',
      receivedAt: new Date(),
      method: 'GET',
      path: '/',
      sourceIp: ctx.sourceIp ?? 'unknown',
      userAgent: null,
      principal: ctx.principal ?? null,
    } as RequestContext,
  };
}

describe('DefaultRateLimitGuard', () => {
  it('allows non-http contexts without limiting', () => {
    const { limiter, calls } = recordingLimiter([]);
    const guard = new DefaultRateLimitGuard(reflectorReturning(undefined), fixedClock(0), limiter);
    expect(guard.canActivate(httpContext({}, 'C', 'h', 'ws'))).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('applies the unauthenticated default keyed by sourceIp', () => {
    const { limiter, calls } = recordingLimiter([ALLOW]);
    const guard = new DefaultRateLimitGuard(
      reflectorReturning(undefined),
      fixedClock(1234),
      limiter,
    );
    expect(guard.canActivate(httpContext(requestWith({ sourceIp: '10.0.0.1' })))).toBe(true);
    expect(calls).toEqual([
      { key: 'default:ip:10.0.0.1', nowMs: 1234, limit: 100, windowMs: 300000 },
    ]);
  });

  it('falls back to request.ip then "unknown" when sourceIp is absent', () => {
    const { limiter, calls } = recordingLimiter([ALLOW]);
    const guard = new DefaultRateLimitGuard(reflectorReturning(undefined), fixedClock(0), limiter);
    const req: Partial<Request> = {
      ip: '192.168.1.5',
      orbitContext: {
        requestId: 'r',
        receivedAt: new Date(),
        method: 'GET',
        path: '/',
        sourceIp: undefined as unknown as string,
        userAgent: null,
        principal: null,
      } as RequestContext,
    };
    expect(guard.canActivate(httpContext(req))).toBe(true);
    expect(calls[0]?.key).toBe('default:ip:192.168.1.5');
  });

  it('uses "unknown" when neither sourceIp nor request.ip is present', () => {
    const { limiter, calls } = recordingLimiter([ALLOW]);
    const guard = new DefaultRateLimitGuard(reflectorReturning(undefined), fixedClock(0), limiter);
    const req: Partial<Request> = { orbitContext: undefined };
    expect(guard.canActivate(httpContext(req))).toBe(true);
    expect(calls[0]?.key).toBe('default:ip:unknown');
  });

  it('applies the authenticated default keyed by user id', () => {
    const { limiter, calls } = recordingLimiter([ALLOW]);
    const guard = new DefaultRateLimitGuard(
      reflectorReturning(undefined),
      fixedClock(500),
      limiter,
    );
    expect(guard.canActivate(httpContext(requestWith({ principal: principal('u-9') })))).toBe(true);
    expect(calls).toEqual([{ key: 'default:user:u-9', nowMs: 500, limit: 300, windowMs: 300000 }]);
  });

  it('enforces the endpoint-specific limit before the default (authenticated)', () => {
    const { limiter, calls } = recordingLimiter([ALLOW, ALLOW]);
    const endpoint: EndpointRateLimit = { limit: 5, windowSeconds: 60 };
    const guard = new DefaultRateLimitGuard(reflectorReturning(endpoint), fixedClock(0), limiter);
    expect(
      guard.canActivate(
        httpContext(requestWith({ principal: principal('u-1') }), 'AuthController', 'login'),
      ),
    ).toBe(true);
    expect(calls[0]).toEqual({
      key: 'endpoint:AuthController.login:user:u-1',
      nowMs: 0,
      limit: 5,
      windowMs: 60000,
    });
    expect(calls[1]?.key).toBe('default:user:u-1');
  });

  it('keys the endpoint-specific limit by IP when unauthenticated', () => {
    const { limiter, calls } = recordingLimiter([ALLOW, ALLOW]);
    const endpoint: EndpointRateLimit = { limit: 3, windowSeconds: 10 };
    const guard = new DefaultRateLimitGuard(reflectorReturning(endpoint), fixedClock(0), limiter);
    expect(
      guard.canActivate(
        httpContext(requestWith({ sourceIp: '8.8.8.8' }), 'AuthController', 'login'),
      ),
    ).toBe(true);
    expect(calls[0]?.key).toBe('endpoint:AuthController.login:ip:8.8.8.8');
  });

  it('throws RATE_LIMITED with retryAfterSeconds when the endpoint limit denies', () => {
    const { limiter } = recordingLimiter([DENY]);
    const endpoint: EndpointRateLimit = { limit: 1, windowSeconds: 10 };
    const guard = new DefaultRateLimitGuard(reflectorReturning(endpoint), fixedClock(0), limiter);
    try {
      guard.canActivate(httpContext(requestWith({ sourceIp: '1.1.1.1' })));
      throw new Error('expected RATE_LIMITED');
    } catch (error) {
      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).code).toBe('RATE_LIMITED');
      expect((error as ApplicationError).retryAfterSeconds).toBe(42);
    }
  });

  it('throws RATE_LIMITED when the default limit denies', () => {
    const { limiter } = recordingLimiter([DENY]);
    const guard = new DefaultRateLimitGuard(reflectorReturning(undefined), fixedClock(0), limiter);
    try {
      guard.canActivate(httpContext(requestWith({ principal: principal('u-2') })));
      throw new Error('expected RATE_LIMITED');
    } catch (error) {
      expect((error as ApplicationError).code).toBe('RATE_LIMITED');
    }
  });
});
