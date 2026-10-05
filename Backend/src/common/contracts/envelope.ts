import { FieldError, StableErrorCode } from '../errors/application-error';

export interface PaginationMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
  readonly hasNextPage: boolean;
  readonly hasPreviousPage: boolean;
}

export interface ResponseMeta {
  readonly requestId: string;
  readonly timestamp: string;
}

export interface SuccessEnvelope<T> {
  readonly success: true;
  readonly data: T;
  readonly meta: ResponseMeta & { pagination?: PaginationMeta };
}

export interface ErrorEnvelope {
  readonly success: false;
  readonly error: {
    readonly code: StableErrorCode;
    readonly message: string;
    readonly details?: readonly FieldError[];
  };
  readonly meta: ResponseMeta & { path: string; method: string };
}

/** Marker returned by use cases to carry data plus pagination for the interceptor. */
export class PaginatedResult<T> {
  constructor(
    readonly items: readonly T[],
    readonly pagination: PaginationMeta,
  ) {}
}
