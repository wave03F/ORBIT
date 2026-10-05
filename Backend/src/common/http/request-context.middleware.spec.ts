import type { NextFunction, Request, Response } from 'express';
import { RequestContextMiddleware } from './request-context.middleware';
import { InflightTracker } from '../shutdown/inflight-tracker';
import type { Clock } from '../ports/clock.port';
import type { UuidSource } from '../ports/uuid.port';
import type { AppConfig } from '../../config/app-config';

const clock: Clock = {
  now: () => new Date('2026-01-01T00:00:00.000Z'),
  monotonicMilliseconds: () => 0,
};
const uuid: UuidSource = { v4: () => 'generated-uuid' };

function makeConfig(nodeEnv: AppConfig['nodeEnv']): AppConfig {
  return { nodeEnv } as AppConfig;
}

interface MockRes {
  headers: Record<string, string>;
  listeners: Record<string, () => void>;
}

function mockReqRes(
  headers: Record<string, string | undefined>,
  opts: { secure?: boolean; method?: string } = {},
): { req: Request; res: Response; captured: MockRes } {
  const captured: MockRes = { headers: {}, listeners: {} };
  const req = {
    headers,
    method: opts.method ?? 'GET',
    originalUrl: '/api/v1/thing',
    ip: '203.0.113.5',
    secure: opts.secure ?? false,
    socket: { remoteAddress: '203.0.113.5' },
  } as unknown as Request;
  const res = {
    setHeader: (name: string, value: string) => {
      captured.headers[name] = value;
    },
    on: (event: string, cb: () => void) => {
      captured.listeners[event] = cb;
    },
  } as unknown as Response;
  return { req, res, captured };
}

describe('RequestContextMiddleware', () => {
  it('sets universal security headers and echoes a generated request id', () => {
    const inflight = new InflightTracker();
    const mw = new RequestContextMiddleware(makeConfig('development'), clock, uuid, inflight);
    const { req, res, captured } = mockReqRes({});
    const next = jest.fn() as unknown as NextFunction;

    mw.use(req, res, next);

    expect(captured.headers['X-Request-Id']).toBe('generated-uuid');
    expect(captured.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(captured.headers['X-Frame-Options']).toBe('DENY');
    expect(captured.headers['Referrer-Policy']).toBe('no-referrer');
    expect(req.orbitContext?.requestId).toBe('generated-uuid');
    expect(inflight.inflightCount).toBe(1);
    expect(next).toHaveBeenCalled();
  });

  it('preserves a valid supplied request id', () => {
    const mw = new RequestContextMiddleware(
      makeConfig('development'),
      clock,
      uuid,
      new InflightTracker(),
    );
    const { req, res, captured } = mockReqRes({ 'x-request-id': 'client-id-123' });
    mw.use(req, res, jest.fn() as unknown as NextFunction);
    expect(captured.headers['X-Request-Id']).toBe('client-id-123');
  });

  it('adds HSTS only for production HTTPS', () => {
    const mw = new RequestContextMiddleware(
      makeConfig('production'),
      clock,
      uuid,
      new InflightTracker(),
    );
    const { req, res, captured } = mockReqRes({}, { secure: true });
    mw.use(req, res, jest.fn() as unknown as NextFunction);
    expect(captured.headers['Strict-Transport-Security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
  });

  it('omits HSTS outside production', () => {
    const mw = new RequestContextMiddleware(
      makeConfig('development'),
      clock,
      uuid,
      new InflightTracker(),
    );
    const { req, res, captured } = mockReqRes({}, { secure: true });
    mw.use(req, res, jest.fn() as unknown as NextFunction);
    expect(captured.headers['Strict-Transport-Security']).toBeUndefined();
  });

  it('decrements inflight on response finish', () => {
    const inflight = new InflightTracker();
    const mw = new RequestContextMiddleware(makeConfig('development'), clock, uuid, inflight);
    const { req, res, captured } = mockReqRes({});
    mw.use(req, res, jest.fn() as unknown as NextFunction);
    expect(inflight.inflightCount).toBe(1);
    captured.listeners.finish?.();
    expect(inflight.inflightCount).toBe(0);
  });
});
