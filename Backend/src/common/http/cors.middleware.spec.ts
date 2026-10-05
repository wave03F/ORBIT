import { CorsMiddleware, evaluateCorsOrigin } from './cors.middleware';
import { ApplicationError } from '../errors/application-error';
import type { AppConfig } from '../../config/app-config';
import type { NextFunction, Request, Response } from 'express';

describe('evaluateCorsOrigin', () => {
  const allowed = new Set(['http://a.test', 'https://b.test:8443']);

  it('returns no-origin when the Origin header is absent', () => {
    expect(evaluateCorsOrigin(undefined, allowed)).toEqual({ kind: 'no-origin' });
  });

  it('allows an exact match', () => {
    expect(evaluateCorsOrigin('http://a.test', allowed)).toEqual({
      kind: 'allowed',
      origin: 'http://a.test',
    });
  });

  it('denies an unmatched origin', () => {
    expect(evaluateCorsOrigin('http://evil.test', allowed)).toEqual({ kind: 'denied' });
  });

  it('denies on case or port mismatch', () => {
    expect(evaluateCorsOrigin('https://b.test', allowed)).toEqual({ kind: 'denied' });
    expect(evaluateCorsOrigin('http://A.test', allowed)).toEqual({ kind: 'denied' });
  });
});

describe('CorsMiddleware.use', () => {
  const config = { corsOrigins: new Set(['http://a.test']) } as unknown as AppConfig;
  const middleware = new CorsMiddleware(config);

  interface Captured {
    headers: Record<string, string>;
    statusCode?: number;
    ended: boolean;
  }

  function run(
    headers: Record<string, string | undefined>,
    method = 'GET',
  ): { captured: Captured; next: jest.Mock } {
    const captured: Captured = { headers: {}, ended: false };
    const req = { headers, method } as unknown as Request;
    const res = {
      setHeader: (name: string, value: string) => {
        captured.headers[name] = value;
      },
      status: (code: number) => {
        captured.statusCode = code;
        return res;
      },
      end: () => {
        captured.ended = true;
      },
    } as unknown as Response;
    const next = jest.fn();
    middleware.use(req, res, next as unknown as NextFunction);
    return { captured, next };
  }

  it('passes through when no Origin header is present', () => {
    const { captured, next } = run({});
    expect(next).toHaveBeenCalled();
    expect(captured.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('sets allow headers for an allowed origin', () => {
    const { captured, next } = run({ origin: 'http://a.test' });
    expect(captured.headers['Access-Control-Allow-Origin']).toBe('http://a.test');
    expect(captured.headers['Access-Control-Allow-Methods']).toContain('GET');
    expect(next).toHaveBeenCalled();
  });

  it('short-circuits an allowed preflight OPTIONS with 204', () => {
    const { captured, next } = run({ origin: 'http://a.test' }, 'OPTIONS');
    expect(captured.statusCode).toBe(204);
    expect(captured.ended).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  it('throws FORBIDDEN for a denied origin', () => {
    expect(() => run({ origin: 'http://evil.test' })).toThrow(ApplicationError);
  });
});
