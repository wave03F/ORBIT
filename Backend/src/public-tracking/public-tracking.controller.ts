import { Controller, Get, HttpStatus, Inject, Param, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { PublicRoute } from '../common/decorators/auth.decorators';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { RawResponse } from '../common/interceptors/success-envelope.interceptor';
import { ifNoneMatchMatches, publicTrackingEtag } from './public-tracking.view';
import {
  PUBLIC_TRACKING_LIMIT,
  PUBLIC_TRACKING_WINDOW_SECONDS,
  PublicTrackingService,
} from './public-tracking.service';

/**
 * Unauthenticated public tracking (Requirement 11.1). The endpoint-specific
 * admission limit is declared as route metadata so the DefaultRateLimitGuard
 * enforces it before the handler runs — therefore before tracking-number
 * format evaluation, shipment lookup, and `If-None-Match` evaluation — and
 * before the default unauthenticated limit (Requirements 11.1.9, 3.3.20).
 *
 * The handler writes the response directly so a 304 carries zero body bytes
 * while a 200 carries the standard Success_Envelope.
 */
@Controller('public/tracking')
@PublicRoute()
export class PublicTrackingController {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly tracking: PublicTrackingService,
  ) {}

  @Get(':trackingNumber')
  @RateLimit(PUBLIC_TRACKING_LIMIT, PUBLIC_TRACKING_WINDOW_SECONDS)
  async track(
    @Param('trackingNumber') trackingNumber: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<RawResponse> {
    try {
      const view = await this.tracking.view(trackingNumber);
      const etag = publicTrackingEtag(view);

      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=30');

      if (ifNoneMatchMatches(req.headers['if-none-match'], etag)) {
        res.status(HttpStatus.NOT_MODIFIED).end();
        return new RawResponse();
      }

      // Written with `end` rather than `json` so Express performs no weak
      // freshness comparison of its own: only a complete strong member or `*`
      // produces a 304 (Requirement 11.1.19).
      const envelope = JSON.stringify({
        success: true,
        data: view,
        meta: {
          requestId: req.orbitContext?.requestId ?? 'unknown',
          timestamp: this.clock.now().toISOString(),
        },
      });
      res.status(HttpStatus.OK);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(envelope);
      return new RawResponse();
    } catch (error) {
      // A failure response carries no validator and is never stored
      // (Requirement 11.1.8).
      res.removeHeader('ETag');
      res.setHeader('Cache-Control', 'no-store');
      throw error;
    }
  }
}
