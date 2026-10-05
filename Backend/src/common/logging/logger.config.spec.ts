import { buildLoggerParams } from './logger.config';
import type { AppConfig } from '../../config/app-config';

function makeConfig(logLevel: AppConfig['logLevel']): AppConfig {
  return { logLevel } as AppConfig;
}

describe('buildLoggerParams', () => {
  it('uses the configured log level and enables autoLogging', () => {
    const params = buildLoggerParams(makeConfig('debug'));
    const pinoHttp = params.pinoHttp as Record<string, unknown>;
    expect(pinoHttp.level).toBe('debug');
    expect(pinoHttp.autoLogging).toBe(true);
  });

  it('derives the request id from orbitContext', () => {
    const params = buildLoggerParams(makeConfig('info'));
    const pinoHttp = params.pinoHttp as {
      genReqId: (req: unknown) => string;
      customProps: (req: unknown) => Record<string, unknown>;
    };
    const req = { orbitContext: { requestId: 'req-9', principal: { userId: 'user-1' } } };
    expect(pinoHttp.genReqId(req)).toBe('req-9');
    expect(pinoHttp.customProps(req)).toEqual({ requestId: 'req-9', userId: 'user-1' });
  });

  it('falls back to unknown/null when context is missing', () => {
    const params = buildLoggerParams(makeConfig('info'));
    const pinoHttp = params.pinoHttp as {
      genReqId: (req: unknown) => string;
      customProps: (req: unknown) => Record<string, unknown>;
    };
    expect(pinoHttp.genReqId({})).toBe('unknown');
    expect(pinoHttp.customProps({})).toEqual({ requestId: 'unknown', userId: null });
  });

  it('serializes the request route template and status code', () => {
    const params = buildLoggerParams(makeConfig('info'));
    const pinoHttp = params.pinoHttp as {
      serializers: {
        req: (req: unknown) => Record<string, unknown>;
        res: (res: unknown) => Record<string, unknown>;
      };
    };
    expect(pinoHttp.serializers.req({ method: 'GET', route: { path: '/api/v1/x' } })).toEqual({
      method: 'GET',
      route: '/api/v1/x',
    });
    expect(pinoHttp.serializers.req({ method: 'GET' })).toEqual({
      method: 'GET',
      route: 'unmatched',
    });
    expect(pinoHttp.serializers.res({ statusCode: 200 })).toEqual({ statusCode: 200 });
  });

  it('redacts standard secret paths', () => {
    const params = buildLoggerParams(makeConfig('info'));
    const pinoHttp = params.pinoHttp as { redact: { paths: string[]; censor: string } };
    expect(pinoHttp.redact.paths).toContain('req.headers.authorization');
    expect(pinoHttp.redact.paths).toContain('req.body.password');
    expect(pinoHttp.redact.censor).toBe('[REDACTED]');
  });

  it('provides custom log messages', () => {
    const params = buildLoggerParams(makeConfig('info'));
    const pinoHttp = params.pinoHttp as {
      customSuccessMessage: () => string;
      customErrorMessage: () => string;
      customReceivedMessage: () => string;
    };
    expect(pinoHttp.customSuccessMessage()).toBe('request completed');
    expect(pinoHttp.customErrorMessage()).toBe('request errored');
    expect(pinoHttp.customReceivedMessage()).toBe('request received');
  });
});
