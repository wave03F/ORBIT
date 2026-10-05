import fc from 'fast-check';
import { buildPaginationMeta } from './pagination.util';
import { exactMatch, inclusiveDateRange, intersectFilters } from './filter.util';

/**
 * Feature: orbit-backend, Property 15: Filter intersections and totals match a reference model
 *
 * For any generated collection and valid filter combination, every returned
 * row satisfies every filter, and total/pagination metadata equal the complete
 * filtered cardinality.
 */

interface Row {
  id: string;
  status: 'A' | 'B' | 'C';
  createdAtMs: number;
}

describe('Feature: orbit-backend, Property 15: Filter intersections and totals match a reference model', () => {
  it('returns only rows satisfying every filter with exact totals', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 10 }),
            status: fc.constantFrom<'A' | 'B' | 'C'>('A', 'B', 'C'),
            createdAtMs: fc.integer({ min: 0, max: 1_000_000 }),
          }),
          { selector: (r) => r.id, minLength: 0, maxLength: 200 },
        ),
        fc.option(fc.constantFrom<'A' | 'B' | 'C'>('A', 'B', 'C'), { nil: undefined }),
        fc.option(fc.integer({ min: 0, max: 1_000_000 }), { nil: undefined }),
        fc.option(fc.integer({ min: 0, max: 1_000_000 }), { nil: undefined }),
        fc.integer({ min: 1, max: 50 }),
        (rows: Row[], statusFilter, fromMs, toMs, limit) => {
          // Normalize a possibly-reversed range to a valid one.
          const from =
            fromMs === undefined ? undefined : new Date(Math.min(fromMs, toMs ?? fromMs));
          const to = toMs === undefined ? undefined : new Date(Math.max(toMs, fromMs ?? toMs));

          const filtered = intersectFilters(rows, [
            exactMatch((r) => r.status, statusFilter),
            inclusiveDateRange((r) => new Date(r.createdAtMs), from, to),
          ]);

          // Every returned row satisfies every predicate.
          for (const row of filtered) {
            if (statusFilter !== undefined) {
              expect(row.status).toBe(statusFilter);
            }
            if (from !== undefined) {
              expect(row.createdAtMs).toBeGreaterThanOrEqual(from.getTime());
            }
            if (to !== undefined) {
              expect(row.createdAtMs).toBeLessThanOrEqual(to.getTime());
            }
          }

          // Reference cardinality computed independently.
          const referenceCount = rows.filter((r) => {
            const statusOk = statusFilter === undefined || r.status === statusFilter;
            const fromOk = from === undefined || r.createdAtMs >= from.getTime();
            const toOk = to === undefined || r.createdAtMs <= to.getTime();
            return statusOk && fromOk && toOk;
          }).length;

          expect(filtered).toHaveLength(referenceCount);

          const meta = buildPaginationMeta(1, limit, filtered.length);
          expect(meta.total).toBe(referenceCount);
          expect(meta.totalPages).toBe(
            referenceCount === 0 ? 0 : Math.ceil(referenceCount / limit),
          );
        },
      ),
      { numRuns: 200 },
    );
  });
});
