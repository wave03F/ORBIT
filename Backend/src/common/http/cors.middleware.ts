import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { ApplicationError } from '../errors/application-error';

const ALLOWED_METHODS = 'GET,POST,PATCH,OPTIONS';
const ALLOWED_HEADERS = 'Authorization,Content-Type,X-Request-Id';

/**
 * Decide whether a request Origin is permitted (Requirement 1.2.18–1.2.20):
 * - absent Origin: allowed, no origin denial applied
 * - exact match to a configured origin: allowed
 * - present but unmatched: denied
 */
export function evaluateCorsOrigin(
  origin: string | undefined,
  allowed: ReadonlySet<string>,
): { kind: 'no-origin' } | { kind: 'allowed'; origin: string } | { kind: 'denied' } {
  if (origin === undefined) {
    return { kind: 'no-origin' };
  }
  if (allowed.has(origin)) {
    return { kind: 'allowed', origin };
  }
  return { kind: 'denied' };
}

/**
 * Enforce CORS admission before any controller or business mutation. A denied
 * origin yields a 403 Error_Envelope via the global exception filter.
 */
@Injectable()
export class CorsMiddleware implements NestMiddleware {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const origin = headerValue(req, 'origin');
    const decision = evaluateCorsOrigin(origin, this.config.corsOrigins);

    if (decision.kind === 'denied') {
      throw new ApplicationError('FORBIDDEN', 'Origin not allowed');
    }

    if (decision.kind === 'allowed') {
      res.setHeader('Access-Control-Allow-Origin', decision.origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
      res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }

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
