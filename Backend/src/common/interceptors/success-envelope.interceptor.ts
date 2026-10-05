import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { CLOCK } from '../ports/clock.port';
import type { Clock } from '../ports/clock.port';
import { PaginatedResult, SuccessEnvelope } from '../contracts/envelope';

/** Responses carrying this marker are sent verbatim (e.g. image/png, 304). */
export const RAW_RESPONSE = Symbol('RAW_RESPONSE');

export class RawResponse {
  readonly [RAW_RESPONSE] = true;
  constructor(readonly handled: true = true) {}
}

/**
 * Wraps successful JSON use-case results in exactly one Success_Envelope with
 * request id and UTC timestamp metadata (Requirement 1.3.5). Paginated results
 * add pagination metadata. Raw responses bypass wrapping.
 */
@Injectable()
export class SuccessEnvelopeInterceptor implements NestInterceptor {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const requestId = req.orbitContext?.requestId ?? 'unknown';
    const timestamp = this.clock.now().toISOString();

    return next.handle().pipe(
      map((payload: unknown) => {
        if (payload instanceof RawResponse) {
          return undefined;
        }
        if (isRawResponse(http.getResponse<Response>())) {
          return payload;
        }
        if (payload instanceof PaginatedResult) {
          const envelope: SuccessEnvelope<unknown> = {
            success: true,
            data: payload.items,
            meta: { requestId, timestamp, pagination: payload.pagination },
          };
          return envelope;
        }
        const envelope: SuccessEnvelope<unknown> = {
          success: true,
          data: payload ?? null,
          meta: { requestId, timestamp },
        };
        return envelope;
      }),
    );
  }
}

function isRawResponse(res: Response): boolean {
  const contentType = res.getHeader('Content-Type');
  return typeof contentType === 'string' && !contentType.includes('application/json');
}
