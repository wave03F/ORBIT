/**
 * Pure helpers for applying the logical intersection of endpoint filters to a
 * collection and deriving pagination totals from the complete filtered set.
 * Database queries use the same semantics (AND of all supplied predicates).
 */

export type Predicate<T> = (item: T) => boolean;

/** Keep only items satisfying every supplied predicate (logical AND). */
export function intersectFilters<T>(items: readonly T[], predicates: readonly Predicate<T>[]): T[] {
  return items.filter((item) => predicates.every((p) => p(item)));
}

/** Inclusive date-range predicate on a selected instant field. */
export function inclusiveDateRange<T>(
  select: (item: T) => Date,
  from: Date | undefined,
  to: Date | undefined,
): Predicate<T> {
  return (item: T) => {
    const value = select(item).getTime();
    if (from !== undefined && value < from.getTime()) {
      return false;
    }
    if (to !== undefined && value > to.getTime()) {
      return false;
    }
    return true;
  };
}

/** Exact-match predicate; an undefined filter value matches everything. */
export function exactMatch<T, V>(select: (item: T) => V, value: V | undefined): Predicate<T> {
  return (item: T) => value === undefined || select(item) === value;
}

/**
 * Reject a reversed date range (from later than to) — callers map this to
 * HTTP 400 VALIDATION_ERROR (Requirement 1.3.14).
 */
export function isReversedRange(from: Date | undefined, to: Date | undefined): boolean {
  return from !== undefined && to !== undefined && from.getTime() > to.getTime();
}
