import { PaginationMeta } from '../contracts/envelope';

/**
 * Compute pagination metadata per Requirement 1.3.9 and 1.3.12.
 * - totalPages = total === 0 ? 0 : ceil(total / limit)
 * - hasPreviousPage = page > 1 && total > 0
 * - hasNextPage = page < totalPages
 */
export function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  if (!Number.isInteger(page) || page < 1) {
    throw new Error('page must be an integer >= 1');
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error('limit must be an integer >= 1');
  }
  if (!Number.isInteger(total) || total < 0) {
    throw new Error('total must be a non-negative integer');
  }
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasPreviousPage: page > 1 && total > 0,
    hasNextPage: page < totalPages,
  };
}

/** Zero-based offset for a 1-based page. */
export function offsetFor(page: number, limit: number): number {
  return (page - 1) * limit;
}

export type SortOrder = 'asc' | 'desc';

/**
 * Build a deterministic order-by sequence: the primary sort field followed by
 * `id` in the same direction, so equal primary values have a stable total
 * order (Requirement 1.3.11).
 */
export function orderByWithIdTieBreak<F extends string>(
  primaryField: F,
  order: SortOrder,
): ReadonlyArray<{ field: F | 'id'; order: SortOrder }> {
  return [
    { field: primaryField, order },
    { field: 'id', order },
  ];
}
