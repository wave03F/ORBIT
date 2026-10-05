import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Inject,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CLOCK } from '../ports/clock.port';
import type { Clock } from '../ports/clock.port';
import {
  ApplicationError,
  DEFAULT_STATUS_FOR_CODE,
  FieldError,
  StableErrorCode,
} from '../errors/application-error';
import { ErrorEnvelope } from '../contracts/envelope';

/**
 * The single translator of failures into Error_Envelope responses
 * (Requirement 1.3.6). Internal details (stack, SQL, Prisma, PII) never reach
 * the client; unexpected errors become a generic INTERNAL_ERROR (1.2.26).
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const requestId = req.orbitContext?.requestId ?? 'unknown';

    const mapped = this.mapException(exception, requestId);

    if (mapped.retryAfterSeconds !== undefined) {
      res.setHeader('Retry-After', String(mapped.retryAfterSeconds));
    }

    // An error response is never a cacheable representation and never carries
    // a validator (Requirements 11.1.8, 11.1.13, 12.1.3).
    res.removeHeader('ETag');
    res.setHeader('Cache-Control', 'no-store');

    const envelope: ErrorEnvelope = {
      success: false,
      error: {
        code: mapped.code,
        message: mapped.message,
        ...(mapped.details ? { details: mapped.details } : {}),
      },
      meta: {
        requestId,
        timestamp: this.clock.now().toISOString(),
        path: req.originalUrl ?? req.url ?? 'unknown',
        method: req.method ?? 'unknown',
      },
    };

    // Written with `end` rather than `json` so Express never generates an
    // entity tag for a failure response and never performs its own weak
    // freshness comparison (Requirements 11.1.8, 11.1.13).
    res.status(mapped.httpStatus);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(envelope));
  }

  private mapException(
    exception: unknown,
    requestId: string,
  ): {
    code: StableErrorCode;
    message: string;
    httpStatus: number;
    details?: readonly FieldError[];
    retryAfterSeconds?: number;
  } {
    if (exception instanceof ApplicationError) {
      return {
        code: exception.code,
        message: exception.message,
        httpStatus: exception.httpStatus,
        details: exception.details,
        retryAfterSeconds: exception.retryAfterSeconds,
      };
    }

    if (exception instanceof HttpException) {
      return this.mapHttpException(exception);
    }

    // Express body-parser errors (oversized body / malformed JSON).
    const bodyParserMapped = mapBodyParserError(exception);
    if (bodyParserMapped) {
      return bodyParserMapped;
    }

    // Unknown/unhandled error: emit an internal log with the request id and
    // return a generic 500 with no internal detail (Requirement 1.2.26).
    this.logger.error(`Unhandled error for request ${requestId}: ${describeError(exception)}`);
    return {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      httpStatus: DEFAULT_STATUS_FOR_CODE.INTERNAL_ERROR,
    };
  }

  private mapHttpException(exception: HttpException): {
    code: StableErrorCode;
    message: string;
    httpStatus: number;
    details?: readonly FieldError[];
  } {
    const status = exception.getStatus();
    const response = exception.getResponse();

    // class-validator / ValidationPipe failures arrive as 400 with a
    // message array. Convert to VALIDATION_ERROR with field details.
    if (status === 400) {
      const details = extractValidationDetails(response);
      return {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        httpStatus: 400,
        ...(details.length > 0 ? { details } : {}),
      };
    }

    const code = statusToCode(status);
    return {
      code,
      message: safeMessage(code),
      httpStatus: status,
    };
  }
}

function statusToCode(status: number): StableErrorCode {
  switch (status) {
    case 401:
      return 'AUTHENTICATION_REQUIRED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'RESOURCE_NOT_FOUND';
    case 409:
      return 'DUPLICATE_RESOURCE';
    case 413:
      return 'VALIDATION_ERROR';
    case 429:
      return 'RATE_LIMITED';
    case 503:
      return 'DATABASE_UNAVAILABLE';
    default:
      return 'INTERNAL_ERROR';
  }
}

function safeMessage(code: StableErrorCode): string {
  switch (code) {
    case 'AUTHENTICATION_REQUIRED':
      return 'Authentication required';
    case 'FORBIDDEN':
      return 'Operation not permitted';
    case 'RESOURCE_NOT_FOUND':
      return 'Resource not found';
    case 'RATE_LIMITED':
      return 'Too many requests';
    case 'VALIDATION_ERROR':
      return 'Request validation failed';
    default:
      return 'An unexpected error occurred';
  }
}

function extractValidationDetails(response: unknown): FieldError[] {
  if (typeof response !== 'object' || response === null) {
    return [];
  }
  const message = (response as { message?: unknown }).message;
  if (Array.isArray(message)) {
    return message
      .filter((m): m is string => typeof m === 'string')
      .map((m) => ({ field: inferField(m), message: m }));
  }
  return [];
}

function inferField(message: string): string {
  // class-validator messages start with the property name.
  const firstToken = message.split(' ')[0];
  return firstToken ?? 'unknown';
}

function describeError(exception: unknown): string {
  if (exception instanceof Error) {
    return `${exception.name}: ${exception.message}`;
  }
  return 'non-error thrown';
}

/**
 * Map Express body-parser errors to stable codes. Oversized bodies become
 * HTTP 413 (Requirement 1.2.21); malformed JSON becomes VALIDATION_ERROR.
 */
function mapBodyParserError(exception: unknown): {
  code: StableErrorCode;
  message: string;
  httpStatus: number;
} | null {
  if (typeof exception !== 'object' || exception === null) {
    return null;
  }
  const err = exception as { type?: unknown; status?: unknown; statusCode?: unknown };
  const status = typeof err.status === 'number' ? err.status : err.statusCode;
  if (err.type === 'entity.too.large' || status === 413) {
    return { code: 'VALIDATION_ERROR', message: 'Request body too large', httpStatus: 413 };
  }
  if (err.type === 'entity.parse.failed' || err.type === 'encoding.unsupported') {
    return { code: 'VALIDATION_ERROR', message: 'Malformed request body', httpStatus: 400 };
  }
  return null;
}
