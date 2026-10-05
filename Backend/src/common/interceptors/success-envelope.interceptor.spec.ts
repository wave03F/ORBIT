import { lastValueFrom, of } from 'rxjs';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { RawResponse, SuccessEnvelopeInterceptor } from './success-envelope.interceptor';
import { PaginatedResult } from '../contracts/envelope';
import type { Clock } from '../ports/clock.port';
import { buildPaginationMeta } from '../pagination/pagination.util';

const clock: Clock = {
  now: () => new Date('2026-01-01T00:00:00.000Z'),
  monotonicMilliseconds: () => 0,
};

function httpContext(contentType?: string): ExecutionContext {
  const req = { orbitContext: { requestId: 'req-1' } };
  const res = {
    getHeader: (name: string) => (name === 'Content-Type' ? contentType : undefined),
  };
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ExecutionContext;
}

function handlerOf(value: unknown): CallHandler {
  return { handle: () => of(value) };
}

describe('SuccessEnvelopeInterceptor', () => {
  const interceptor = new SuccessEnvelopeInterceptor(clock);

  it('wraps plain data in a success envelope', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(httpContext('application/json'), handlerOf({ id: 1 })),
    );
    expect(result).toEqual({
      success: true,
      data: { id: 1 },
      meta: { requestId: 'req-1', timestamp: '2026-01-01T00:00:00.000Z' },
    });
  });

  it('includes pagination for a PaginatedResult', async () => {
    const paginated = new PaginatedResult([{ id: 1 }], buildPaginationMeta(1, 20, 1));
    const result = (await lastValueFrom(
      interceptor.intercept(httpContext('application/json'), handlerOf(paginated)),
    )) as { data: unknown; meta: { pagination?: unknown } };
    expect(result.data).toEqual([{ id: 1 }]);
    expect(result.meta.pagination).toEqual(buildPaginationMeta(1, 20, 1));
  });

  it('maps null data to null', async () => {
    const result = (await lastValueFrom(
      interceptor.intercept(httpContext('application/json'), handlerOf(undefined)),
    )) as { data: unknown };
    expect(result.data).toBeNull();
  });

  it('bypasses wrapping for a RawResponse marker', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(httpContext('application/json'), handlerOf(new RawResponse())),
    );
    expect(result).toBeUndefined();
  });

  it('bypasses wrapping for a non-json content type', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(httpContext('image/png'), handlerOf(Buffer.from('x'))),
    );
    expect(Buffer.isBuffer(result)).toBe(true);
  });
});
