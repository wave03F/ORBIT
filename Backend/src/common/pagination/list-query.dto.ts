import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/** Convert a string query value to an integer, leaving non-strings untouched
 *  so class-validator can reject them with a VALIDATION_ERROR. Only strictly
 *  base-10 integer strings are converted; anything else is passed through as a
 *  NaN sentinel that fails @IsInt. */
const toInt = ({ value }: { value: unknown }): unknown => {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    if (!/^-?\d+$/.test(value.trim())) {
      return Number.NaN;
    }
    return Number.parseInt(value.trim(), 10);
  }
  return value;
};

export type SortOrderValue = 'asc' | 'desc';

/**
 * List_Query (glossary): `page` integer defaulting to 1 with minimum 1;
 * `limit` integer defaulting to 20 with range 1 through 100; optional
 * `sortOrder` equal to `asc` or `desc`; and optional endpoint-specific
 * `sortBy` and filters (Requirement 1.3.8). Query strings arrive as text, so
 * `page`/`limit` are explicitly converted; implicit conversion is disabled
 * globally. Endpoint DTOs extend this and add their own `sortBy`/filters.
 */
export class ListQueryDto {
  @IsOptional()
  @Transform(toInt)
  @IsInt({ message: 'page must be an integer' })
  @Min(1, { message: 'page must be at least 1' })
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt({ message: 'limit must be an integer' })
  @Min(1, { message: 'limit must be at least 1' })
  @Max(100, { message: 'limit must be at most 100' })
  limit?: number;

  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'sortOrder must be asc or desc' })
  sortOrder?: SortOrderValue;
}

/** Resolve the effective page (default 1). */
export function resolvePage(query: { page?: number }): number {
  return query.page ?? 1;
}

/** Resolve the effective limit (default 20). */
export function resolveLimit(query: { limit?: number }): number {
  return query.limit ?? 20;
}
