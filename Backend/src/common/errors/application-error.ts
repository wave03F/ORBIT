/** Stable, client-facing error codes. Never leak internal detail. */
export type StableErrorCode =
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_REQUIRED'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_TOKEN'
  | 'INVALID_REFRESH_TOKEN'
  | 'FORBIDDEN'
  | 'RESOURCE_NOT_FOUND'
  | 'FEATURE_DISABLED'
  | 'DUPLICATE_RESOURCE'
  | 'INVALID_TRANSITION'
  | 'VERSION_CONFLICT'
  | 'ASSIGNMENT_CONFLICT'
  | 'STALE_LOCATION'
  | 'RATE_LIMITED'
  | 'DATABASE_UNAVAILABLE'
  | 'AI_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface FieldError {
  readonly field: string;
  readonly message: string;
}

/** Default HTTP status for each stable code. */
export const DEFAULT_STATUS_FOR_CODE: Record<StableErrorCode, number> = {
  VALIDATION_ERROR: 400,
  AUTHENTICATION_REQUIRED: 401,
  INVALID_CREDENTIALS: 401,
  INVALID_TOKEN: 401,
  INVALID_REFRESH_TOKEN: 401,
  FORBIDDEN: 403,
  RESOURCE_NOT_FOUND: 404,
  FEATURE_DISABLED: 404,
  DUPLICATE_RESOURCE: 409,
  INVALID_TRANSITION: 409,
  VERSION_CONFLICT: 409,
  ASSIGNMENT_CONFLICT: 409,
  STALE_LOCATION: 409,
  RATE_LIMITED: 429,
  DATABASE_UNAVAILABLE: 503,
  AI_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

/**
 * Application-level error carrying a stable code. The global exception filter
 * is the sole translator of these into Error_Envelope responses.
 */
export class ApplicationError extends Error {
  readonly code: StableErrorCode;
  readonly httpStatus: number;
  readonly details?: readonly FieldError[];
  readonly retryAfterSeconds?: number;

  constructor(
    code: StableErrorCode,
    message: string,
    options?: {
      details?: readonly FieldError[];
      httpStatus?: number;
      retryAfterSeconds?: number;
    },
  ) {
    super(message);
    this.name = 'ApplicationError';
    this.code = code;
    this.httpStatus = options?.httpStatus ?? DEFAULT_STATUS_FOR_CODE[code];
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}
