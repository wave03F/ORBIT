import type { Params } from 'nestjs-pino';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AppConfig } from '../../config/app-config';

interface OrbitRequest extends IncomingMessage {
  orbitContext?: { requestId?: string; principal?: { userId?: string } | null };
  originalUrl?: string;
}

/**
 * Build nestjs-pino parameters. Emits one JSON completion log per HTTP request
 * with request id, method, route template or "unmatched", status, duration,
 * and authenticated user id when known (Requirement 1.2.24). Standard secret
 * paths are redacted here; arbitrary metadata is sanitized via `redact`.
 */
export function buildLoggerParams(config: AppConfig): Params {
  return {
    pinoHttp: {
      level: config.logLevel,
      autoLogging: true,
      // Use the resolved request id as the correlation id.
      genReqId: (req: IncomingMessage) =>
        (req as OrbitRequest).orbitContext?.requestId ?? 'unknown',
      customProps: (req: IncomingMessage) => {
        const ctx = (req as OrbitRequest).orbitContext;
        return {
          requestId: ctx?.requestId ?? 'unknown',
          userId: ctx?.principal?.userId ?? null,
        };
      },
      customSuccessMessage: () => 'request completed',
      customErrorMessage: () => 'request errored',
      customReceivedMessage: () => 'request received',
      serializers: {
        req: (req: OrbitRequest) => ({
          method: req.method,
          route: routeTemplate(req),
        }),
        res: (res: ServerResponse) => ({
          statusCode: res.statusCode,
        }),
      },
      // Standard secret/header redaction (Requirement 1.2.25). Arbitrary
      // metadata uses the recursive `redact` helper at the call site.
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.password',
          'req.body.currentPassword',
          'req.body.newPassword',
          'req.body.accessToken',
          'req.body.refreshToken',
          'req.body.token',
          'res.headers["set-cookie"]',
        ],
        censor: '[REDACTED]',
        remove: false,
      },
    },
  };
}

function routeTemplate(req: OrbitRequest): string {
  // Nest sets req.route for matched routes; fall back to "unmatched".
  const route = (req as unknown as { route?: { path?: string } }).route;
  if (route?.path) {
    return route.path;
  }
  return 'unmatched';
}
