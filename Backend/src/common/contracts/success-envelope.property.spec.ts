import fc from 'fast-check';
import { buildSuccessEnvelope } from './envelope.builder';
import { buildPaginationMeta } from '../pagination/pagination.util';

/**
 * Feature: orbit-backend, Property 17: Successful JSON responses are success-only envelopes
 *
 * For any successful use-case result, envelope mapping produces success: true,
 * data, and required metadata, with no failure-envelope top-level field.
 */

describe('Feature: orbit-backend, Property 17: Successful JSON responses are success-only envelopes', () => {
  it('always produces a success envelope with required metadata and no error field', () => {
    fc.assert(
      fc.property(
        fc.jsonValue(),
        fc.string({ minLength: 1, maxLength: 100 }),
        fc.date({ min: new Date('2000-01-01T00:00:00Z'), max: new Date('2100-01-01T00:00:00Z') }),
        fc.option(
          fc.record({
            page: fc.integer({ min: 1, max: 100 }),
            limit: fc.integer({ min: 1, max: 100 }),
            total: fc.integer({ min: 0, max: 10000 }),
          }),
          { nil: undefined },
        ),
        (data, requestId, timestampDate, pageOpt) => {
          const timestamp = timestampDate.toISOString();
          const pagination =
            pageOpt === undefined
              ? undefined
              : buildPaginationMeta(pageOpt.page, pageOpt.limit, pageOpt.total);
          const env = buildSuccessEnvelope(data, { requestId, timestamp, pagination });

          expect(env.success).toBe(true);
          expect('error' in env).toBe(false);
          expect(env.meta.requestId).toBe(requestId);
          expect(env.meta.timestamp).toBe(timestamp);
          // data is preserved exactly (deep equal).
          expect(env.data).toEqual(data);
          if (pagination) {
            expect(env.meta.pagination).toEqual(pagination);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
