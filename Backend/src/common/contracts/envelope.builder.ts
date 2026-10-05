import { ErrorEnvelope, PaginationMeta, SuccessEnvelope } from '../contracts/envelope';
import { FieldError, StableErrorCode } from '../errors/application-error';

/** Build a Success_Envelope (Requirement 1.3.5). */
export function buildSuccessEnvelope<T>(
  data: T,
  meta: { requestId: string; timestamp: string; pagination?: PaginationMeta },
): SuccessEnvelope<T> {
  return {
    success: true,
    data,
    meta: {
      requestId: meta.requestId,
      timestamp: meta.timestamp,
      ...(meta.pagination ? { pagination: meta.pagination } : {}),
    },
  };
}

/** Build an Error_Envelope (Requirement 1.3.6). */
export function buildErrorEnvelope(
  error: { code: StableErrorCode; message: string; details?: readonly FieldError[] },
  meta: { requestId: string; timestamp: string; path: string; method: string },
): ErrorEnvelope {
  return {
    success: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
    meta,
  };
}
