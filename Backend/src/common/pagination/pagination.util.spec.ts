import { buildPaginationMeta, offsetFor, orderByWithIdTieBreak } from './pagination.util';

describe('buildPaginationMeta', () => {
  it('computes totalPages as ceil(total/limit)', () => {
    expect(buildPaginationMeta(1, 20, 45).totalPages).toBe(3);
    expect(buildPaginationMeta(1, 20, 40).totalPages).toBe(2);
  });

  it('returns zero totals for an empty collection', () => {
    const meta = buildPaginationMeta(1, 20, 0);
    expect(meta).toEqual({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it('sets hasPreviousPage only when page > 1 and total > 0', () => {
    expect(buildPaginationMeta(2, 20, 100).hasPreviousPage).toBe(true);
    expect(buildPaginationMeta(1, 20, 100).hasPreviousPage).toBe(false);
    expect(buildPaginationMeta(2, 20, 0).hasPreviousPage).toBe(false);
  });

  it('sets hasNextPage only when page < totalPages', () => {
    expect(buildPaginationMeta(1, 20, 100).hasNextPage).toBe(true);
    expect(buildPaginationMeta(5, 20, 100).hasNextPage).toBe(false);
  });

  it('keeps requested page/limit even past the end', () => {
    const meta = buildPaginationMeta(10, 20, 40);
    expect(meta.page).toBe(10);
    expect(meta.limit).toBe(20);
    expect(meta.total).toBe(40);
    expect(meta.totalPages).toBe(2);
    expect(meta.hasNextPage).toBe(false);
  });

  it('rejects invalid inputs', () => {
    expect(() => buildPaginationMeta(0, 20, 1)).toThrow();
    expect(() => buildPaginationMeta(1, 0, 1)).toThrow();
    expect(() => buildPaginationMeta(1, 20, -1)).toThrow();
  });
});

describe('offsetFor', () => {
  it('computes a zero-based offset', () => {
    expect(offsetFor(1, 20)).toBe(0);
    expect(offsetFor(3, 20)).toBe(40);
  });
});

describe('orderByWithIdTieBreak', () => {
  it('appends id in the same direction', () => {
    expect(orderByWithIdTieBreak('createdAt', 'desc')).toEqual([
      { field: 'createdAt', order: 'desc' },
      { field: 'id', order: 'desc' },
    ]);
  });
});
