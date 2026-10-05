import fc from 'fast-check';
import { BcryptPasswordHasher } from './bcrypt-password-hasher';
import type { AppConfig } from '../../config/app-config';

const config = { bcryptRounds: 12 } as unknown as AppConfig;
const hasher = new BcryptPasswordHasher(config);

const strongPassword = fc
  .tuple(
    fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
    fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz'),
    fc.constantFrom(...'0123456789'),
    fc.constantFrom('!', '@', '#', '$', '%', ' '),
    fc.stringMatching(/^[A-Za-z0-9]{4,20}$/),
  )
  .map(([upper, lower, digit, special, tail]) => `${upper}${lower}${digit}${special}${tail}`);

/** Feature: orbit-backend, Property 2: Password hashing verifies exactly the supplied password */
describe('Feature: orbit-backend, Property 2: Password hashing verifies exactly the supplied password', () => {
  it('creates cost-12 hashes that accept only the 100 supplied generated passwords', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(strongPassword, { minLength: 100, maxLength: 100 }),
        async (passwords) => {
          await Promise.all(
            passwords.map(async (password) => {
              const hash = await hasher.hash(password);
              expect(hash).toMatch(/^\$2[aby]\$12\$/);
              await expect(hasher.verify(password, hash)).resolves.toBe(true);
              await expect(hasher.verify(`${password}x`, hash)).resolves.toBe(false);
              expect(hash).not.toContain(password);
            }),
          );
        },
      ),
      // One deterministic run carrying 100 generated passwords, which is 100
      // generated cases for this property (Requirement 14.3.35). bcrypt at
      // cost 12 makes 100 separate runs prohibitively slow, and the fixed seed
      // keeps a counterexample reproducible (Requirement 14.3.37).
      { numRuns: 1, seed: 20260302 },
    );
    // 100 hashes plus 200 verifications at cost 12 is roughly 300 deliberately
    // slow operations queued on the libuv thread pool. Coverage instrumentation
    // slows each one further, so the bound is generous on purpose.
  }, 600000);
});
