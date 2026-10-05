import { exactMatch, inclusiveDateRange, intersectFilters, isReversedRange } from './filter.util';

interface Row {
  status: string;
  createdAt: Date;
}

const rows: Row[] = [
  { status: 'A', createdAt: new Date('2026-01-01T00:00:00Z') },
  { status: 'B', createdAt: new Date('2026-01-05T00:00:00Z') },
  { status: 'A', createdAt: new Date('2026-01-10T00:00:00Z') },
];

describe('filter.util', () => {
  it('intersects predicates with logical AND', () => {
    const result = intersectFilters(rows, [
      exactMatch((r) => r.status, 'A'),
      inclusiveDateRange((r) => r.createdAt, new Date('2026-01-02T00:00:00Z'), undefined),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]?.createdAt.toISOString()).toBe('2026-01-10T00:00:00.000Z');
  });

  it('exactMatch with undefined matches everything', () => {
    expect(intersectFilters(rows, [exactMatch((r) => r.status, undefined)])).toHaveLength(3);
  });

  it('inclusiveDateRange includes boundary values', () => {
    const result = intersectFilters(rows, [
      inclusiveDateRange(
        (r) => r.createdAt,
        new Date('2026-01-01T00:00:00Z'),
        new Date('2026-01-05T00:00:00Z'),
      ),
    ]);
    expect(result).toHaveLength(2);
  });

  it('detects a reversed range', () => {
    expect(isReversedRange(new Date('2026-01-10Z'), new Date('2026-01-01Z'))).toBe(true);
    expect(isReversedRange(new Date('2026-01-01Z'), new Date('2026-01-10Z'))).toBe(false);
    expect(isReversedRange(undefined, undefined)).toBe(false);
  });
});
