import fc from 'fast-check';
import { buildErrorEnvelope } from './envelope.builder';
import { DEFAULT_STATUS_FOR_CODE, StableErrorCode } from '../errors/application-error';

/**
 * Feature: orbit-backend, Property 18: Failed JSON responses are error-only envelopes
 *
 * For any mapped application failure, envelope mapping produces success: false,
 * a stable non-sensitive error and required metadata, and no success data field.
 */

const STABLE_CODES = Object.keys(DEFAULT_STATUS_FOR_CODE) as StableErrorCode[];

describe('Feature: orbit-backend, Property 18: Failed JSON responses are error-only envelopes', () => {
  it('always produces an error envelope with a stable code and required metadata', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STABLE_CODES),
        fc.string({ minLength: 1, maxLength: 120 }),
        fc.string({ minLength: 1, maxLength: 100 }),
        fc.date({ min: new Date('2000-01-01T00:00:00Z'), max: new Date('2100-01-01T00:00:00Z') }),
        fc.webUrl(),
        fc.constantFrom('GET', 'POST', 'PATCH', 'OPTIONS'),
        fc.option(
          fc.array(
            fc.record({
              field: fc.string({ minLength: 1, maxLength: 40 }),
              message: fc.string({ minLength: 1, maxLength: 80 }),
            }),
            { maxLength: 5 },
          ),
          { nil: undefined },
        ),
        (code, message, requestId, timestampDate, path, method, details) => {
          const timestamp = timestampDate.toISOString();
          const env = buildErrorEnvelope(
            { code, message, ...(details ? { details } : {}) },
            { requestId, timestamp, path, method },
          );

          expect(env.success).toBe(false);
          expect('data' in env).toBe(false);
          expect(STABLE_CODES).toContain(env.error.code);
          expect(env.meta.requestId).toBe(requestId);
          expect(env.meta.timestamp).toBe(timestamp);
          expect(env.meta.path).toBe(path);
          expect(env.meta.method).toBe(method);
          if (details) {
            expect(env.error.details).toEqual(details);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
