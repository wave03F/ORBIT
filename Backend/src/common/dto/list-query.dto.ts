import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Convert only a base-10 integer string to a number (Requirement 1.3.2).
 * Any other textual form is left untouched so @IsInt reports a validation
 * error rather than silently coercing.
 */
export const toBase10Int = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') {
    return value;
  }
  return /^-?\d+$/.test(value) ? Number.parseInt(value, 10) : value;
};

/** Convert only the exact query strings `true`/`false` to booleans. */
export const toStrictBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
};

/** Trim a string query value; non-strings pass through for validator rejection. */
export const trimValue = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export type SortOrderValue = 'asc' | 'desc';

/**
 * Base List_Query: `page` defaults to 1 (minimum 1), `limit` defaults to 20
 * (range 1 through 100), and optional `sortOrder` is exactly `asc` or `desc`
 * (Requirement 1.3.8). Endpoint DTOs extend this to add their own allowlisted
 * `sortBy` and filters.
 */
export class ListQueryDto {
  @IsOptional()
  @Transform(toBase10Int)
  @IsInt({ message: 'page must be an integer' })
  @Min(1, { message: 'page must be at least 1' })
  page?: number;

  @IsOptional()
  @Transform(toBase10Int)
  @IsInt({ message: 'limit must be an integer' })
  @Min(1, { message: 'limit must be at least 1' })
  @Max(100, { message: 'limit must be at most 100' })
  limit?: number;

  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'sortOrder must be asc or desc' })
  sortOrder?: SortOrderValue;
}

/** Resolved pagination inputs with documented defaults applied. */
export interface ResolvedListQuery {
  readonly page: number;
  readonly limit: number;
  readonly sortOrder: SortOrderValue;
  readonly skip: number;
  readonly take: number;
}

/**
 * Apply List_Query defaults. `defaultSortOrder` differs per endpoint (most
 * collections default to `desc` on `createdAt`).
 */
export function resolveListQuery(
  query: ListQueryDto,
  defaultSortOrder: SortOrderValue = 'desc',
): ResolvedListQuery {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  return {
    page,
    limit,
    sortOrder: query.sortOrder ?? defaultSortOrder,
    skip: (page - 1) * limit,
    take: limit,
  };
}
