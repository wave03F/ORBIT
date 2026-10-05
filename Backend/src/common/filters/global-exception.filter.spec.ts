import { BadRequestException, ForbiddenException, HttpException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { GlobalExceptionFilter } from './global-exception.filter';
import { ApplicationError } from '../errors/application-error';
import type { Clock } from '../ports/clock.port';
import type { ErrorEnvelope } from '../contracts/envelope';

const clock: Clock = {
  now: () => new Date('2026-01-01T00:00:00.000Z'),
  monotonicMilliseconds: () => 0,
};

interface Captured {
  status?: number;
  body?: ErrorEnvelope;
  headers: Record<string, string>;
}

function hostWith(captured: Captured): ArgumentsHost {
  const req = {
    orbitContext: { requestId: 'req-1' },
    originalUrl: '/api/v1/thing',
    method: 'POST',
  };
  const res = {
    setHeader: (name: string, value: string) => {
      captured.headers[name] = value;
    },
    removeHeader: (name: string) => {
      delete captured.headers[name];
    },
    status: (code: number) => {
      captured.status = code;
      return res;
    },
    json: (body: ErrorEnvelope) => {
      captured.body = body;
      return res;
    },
    // The filter writes with `end` so Express generates no entity tag.
    end: (body?: string) => {
      if (typeof body === 'string') {
        captured.body = JSON.parse(body) as ErrorEnvelope;
      }
      return res;
    },
  };
  return {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;
}

describe('GlobalExceptionFilter', () => {
  const filter = new GlobalExceptionFilter(clock);

  it('maps an ApplicationError to its code and status with full metadata', () => {
    const captured: Captured = { headers: {} };
    filter.catch(new ApplicationError('VERSION_CONFLICT', 'stale version'), hostWith(captured));
    expect(captured.status).toBe(409);
    expect(captured.body?.success).toBe(false);
    expect(captured.body?.error.code).toBe('VERSION_CONFLICT');
    expect(captured.body?.meta).toMatchObject({
      requestId: 'req-1',
      path: '/api/v1/thing',
      method: 'POST',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
  });

  it('sets Retry-After when present on the error', () => {
    const captured: Captured = { headers: {} };
    filter.catch(
      new ApplicationError('RATE_LIMITED', 'slow down', { retryAfterSeconds: 42 }),
      hostWith(captured),
    );
    expect(captured.headers['Retry-After']).toBe('42');
  });

  it('maps a validation BadRequestException to VALIDATION_ERROR with details', () => {
    const captured: Captured = { headers: {} };
    filter.catch(
      new BadRequestException({ message: ['email must be an email', 'phone is invalid'] }),
      hostWith(captured),
    );
    expect(captured.status).toBe(400);
    expect(captured.body?.error.code).toBe('VALIDATION_ERROR');
    expect(captured.body?.error.details).toHaveLength(2);
  });

  it('maps a ForbiddenException to FORBIDDEN', () => {
    const captured: Captured = { headers: {} };
    filter.catch(new ForbiddenException(), hostWith(captured));
    expect(captured.status).toBe(403);
    expect(captured.body?.error.code).toBe('FORBIDDEN');
  });

  it('maps a 413 HttpException to a validation error at 413', () => {
    const captured: Captured = { headers: {} };
    filter.catch(new HttpException('too large', 413), hostWith(captured));
    expect(captured.status).toBe(413);
    expect(captured.body?.error.code).toBe('VALIDATION_ERROR');
  });

  it('maps an oversized body-parser error to 413', () => {
    const captured: Captured = { headers: {} };
    filter.catch({ type: 'entity.too.large', status: 413 }, hostWith(captured));
    expect(captured.status).toBe(413);
  });

  it('maps a malformed JSON body-parser error to 400 VALIDATION_ERROR', () => {
    const captured: Captured = { headers: {} };
    filter.catch({ type: 'entity.parse.failed' }, hostWith(captured));
    expect(captured.status).toBe(400);
    expect(captured.body?.error.code).toBe('VALIDATION_ERROR');
  });

  it('maps an unknown error to a generic INTERNAL_ERROR without leaking detail', () => {
    const captured: Captured = { headers: {} };
    filter.catch(new Error('database password is hunter2 at line 5'), hostWith(captured));
    expect(captured.status).toBe(500);
    expect(captured.body?.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(captured.body)).not.toContain('hunter2');
    expect(captured.body?.error.message).toBe('An unexpected error occurred');
  });
});
