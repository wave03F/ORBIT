import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { CLOCK } from '../ports/clock.port';
import type { Clock } from '../ports/clock.port';
import { UUID_SOURCE } from '../ports/uuid.port';
import type { UuidSource } from '../ports/uuid.port';
import type { RequestContext } from '../contracts/request-context';
import { isExternallyHttps } from './forwarded-protocol';
import { InflightTracker } from '../shutdown/inflight-tracker';
import { resolveRequestId } from './request-id.util';

/** Augment Express Request with the ORBIT request context. */
// orbitContext is declared globally in src/types/express.d.ts

/**
 * Establishes the per-request id and context, sets universal security headers,
 * echoes the request id, and tracks in-flight work for graceful shutdown
 * (Requirements 1.2.22â€“1.2.24, 3.3.13).
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(UUID_SOURCE) private readonly uuid: UuidSource,
    private readonly inflight: InflightTracker,
  ) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const requestId = resolveRequestId(headerValue(req, 'x-request-id'), () => this.uuid.v4());

    const context: RequestContext = {
      requestId,
      receivedAt: this.clock.now(),
      method: req.method,
      path: req.originalUrl,
      sourceIp: req.ip ?? req.socket.remoteAddress ?? 'unknown',
      userAgent: headerValue(req, 'user-agent') ?? null,
      principal: null,
    };
    req.orbitContext = context;

    // Echo request id and set universal security headers (Requirement 3.3.13).
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');

    // Production HTTPS gets HSTS (Requirement 3.3.14).
    if (this.config.nodeEnv === 'production' && isExternallyHttps(req, this.config.trustProxy)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    this.inflight.enter();
    let exited = false;
    const markExit = (): void => {
      if (!exited) {
        exited = true;
        this.inflight.exit();
      }
    };
    res.on('finish', markExit);
    res.on('close', markExit);

    next();
  }
}

function headerValue(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}
