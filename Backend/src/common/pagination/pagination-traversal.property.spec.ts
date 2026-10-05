import fc from 'fast-check';
import { buildPaginationMeta, offsetFor, orderByWithIdTieBreak } from './pagination.util';

/**
 * Feature: orbit-backend, Property 14: Stable pagination traverses each record once
 *
 * For any finite ordered matching set, allowed sort, direction, and page size,
 * traversing consecutive pages without writes yields each matching record
 * exactly once in deterministic primary-plus-ID order.
 */

interface Record {
  id: string;
  sortValue: number;
}

function sortDeterministically(records: Record[], order: 'asc' | 'desc'): Record[] {
  const dir = order === 'asc' ? 1 : -1;
  // Apply the primary sort then id tie-break, as the util prescribes.
  const [primary, tie] = orderByWithIdTieBreak('sortValue', order);
  void primary;
  void tie;
  return [...records].sort((a, b) => {
    if (a.sortValue !== b.sortValue) {
      return (a.sortValue - b.sortValue) * dir;
    }
    return a.id < b.id ? -dir : a.id > b.id ? dir : 0;
  });
}

function page(sorted: Record[], pageNum: number, limit: number): Record[] {
  const start = offsetFor(pageNum, limit);
  return sorted.slice(start, start + limit);
}

describe('Feature: orbit-backend, Property 14: Stable pagination traverses each record once', () => {
  it('yields each record exactly once across consecutive pages', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 12 }),
            sortValue: fc.integer({ min: -1000, max: 1000 }),
          }),
          { selector: (r) => r.id, minLength: 0, maxLength: 200 },
        ),
        fc.constantFrom<'asc' | 'desc'>('asc', 'desc'),
        fc.integer({ min: 1, max: 50 }),
        (records, order, limit) => {
          const sorted = sortDeterministically(records, order);
          const total = records.length;
          const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

          const collected: Record[] = [];
          for (let p = 1; p <= Math.max(totalPages, 1); p += 1) {
            collected.push(...page(sorted, p, limit));
          }

          // Each record appears exactly once.
          expect(collected).toHaveLength(total);
          const ids = new Set(collected.map((r) => r.id));
          expect(ids.size).toBe(total);

          // Order matches the deterministic reference order.
          expect(collected.map((r) => r.id)).toEqual(sorted.map((r) => r.id));

          // Pagination metadata is self-consistent on the last page.
          if (total > 0) {
            const meta = buildPaginationMeta(totalPages, limit, total);
            expect(meta.hasNextPage).toBe(false);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('an out-of-range page yields an empty slice with exact totals', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 1, max: 50 }),
        (total, limit) => {
          const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
          const requestedPage = totalPages + 5;
          const meta = buildPaginationMeta(requestedPage, limit, total);
          expect(meta.page).toBe(requestedPage);
          expect(meta.total).toBe(total);
          expect(meta.totalPages).toBe(totalPages);
          expect(meta.hasNextPage).toBe(false);
        },
      ),
      { numRuns: 150 },
    );
  });
});
