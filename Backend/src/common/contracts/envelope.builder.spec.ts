import { buildErrorEnvelope, buildSuccessEnvelope } from './envelope.builder';
import { buildPaginationMeta } from '../pagination/pagination.util';

describe('envelope.builder', () => {
  const meta = { requestId: 'req-1', timestamp: '2026-01-01T00:00:00.000Z' };

  it('builds a success envelope without pagination', () => {
    const env = buildSuccessEnvelope({ x: 1 }, meta);
    expect(env.success).toBe(true);
    expect(env.data).toEqual({ x: 1 });
    expect(env.meta.pagination).toBeUndefined();
  });

  it('builds a success envelope with pagination', () => {
    const pagination = buildPaginationMeta(1, 20, 5);
    const env = buildSuccessEnvelope([{ x: 1 }], { ...meta, pagination });
    expect(env.meta.pagination).toEqual(pagination);
  });

  it('builds an error envelope with path/method', () => {
    const env = buildErrorEnvelope(
      { code: 'VALIDATION_ERROR', message: 'bad', details: [{ field: 'a', message: 'm' }] },
      { ...meta, path: '/api/v1/x', method: 'POST' },
    );
    expect(env.success).toBe(false);
    expect(env.error.code).toBe('VALIDATION_ERROR');
    expect(env.error.details).toHaveLength(1);
    expect(env.meta.path).toBe('/api/v1/x');
    expect(env.meta.method).toBe('POST');
  });
});
