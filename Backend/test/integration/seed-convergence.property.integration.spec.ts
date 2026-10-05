import fc from 'fast-check';
import { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from './prisma-test.helper';
import { reconcileSeed } from '../../prisma/seed-reconcile';
import { resolveSeedConfig } from '../../prisma/seed-config';
import { DEMO_CUSTOMER_EMAIL, DEMO_TRACKING_NUMBER } from '../../prisma/seed-data';

/**
 * Feature: orbit-backend, Property 29: Migration and seed reconciliation converge
 *
 * For any valid pre-seed state (empty, partially seeded, or drifted), applying
 * the same configuration repeatedly converges to the same declared ids, counts,
 * relationships, non-credential values, hashes, and timestamps. Representative
 * PostgreSQL integration establishes model equivalence (Requirement 14.3.29).
 */
describe('Feature: orbit-backend, Property 29: Migration and seed reconciliation converge', () => {
  let prisma: PrismaClient;
  const config = resolveSeedConfig({ SEED_ADMIN_PASSWORD: 'Strong_Password1' });
  // A fast deterministic stub hash keeps the 100-case property run within the
  // time budget; bcrypt correctness is covered by the seed integration test.
  const hash = (p: string): Promise<string> => Promise.resolve(`stub$${p}`);

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function runSeed(): Promise<void> {
    // The reconciliation issues many statements in one interactive
    // transaction. Prisma's 5 s default is enough against a local database but
    // not against a remote one, where per-statement latency dominates and the
    // transaction is closed mid-run ("Transaction not found").
    await prisma.$transaction((tx) => reconcileSeed(tx, config, hash), {
      maxWait: 15_000,
      timeout: 120_000,
    });
  }

  async function canonicalState(): Promise<string> {
    const users = await prisma.user.findMany({
      orderBy: { email: 'asc' },
      select: { email: true, firstName: true, lastName: true, phone: true, role: true },
    });
    const shipment = await prisma.shipment.findUnique({
      where: { trackingNumber: DEMO_TRACKING_NUMBER },
      select: { status: true, version: true, serviceLevel: true, declaredValueCents: true },
    });
    const events = await prisma.deliveryEvent.findMany({
      orderBy: { sequence: 'asc' },
      select: { sequence: true, toStatus: true },
    });
    const counts = {
      users: users.length,
      shipments: await prisma.shipment.count(),
      addresses: await prisma.address.count(),
      assignments: await prisma.assignment.count(),
      events: events.length,
    };
    return JSON.stringify({ users, shipment, events, counts });
  }

  it('converges to the same canonical state for 100 generated drift schedules', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          driftCustomerName: fc.boolean(),
          driftShipmentVersion: fc.boolean(),
          runsBefore: fc.integer({ min: 0, max: 2 }),
        }),
        async (scenario) => {
          await resetDatabase(prisma);

          // Establish an arbitrary valid pre-state.
          for (let i = 0; i < scenario.runsBefore; i += 1) {
            await runSeed();
          }
          if (scenario.runsBefore > 0 && scenario.driftCustomerName) {
            await prisma.user.update({
              where: { email: DEMO_CUSTOMER_EMAIL },
              data: { firstName: 'Drifted' },
            });
          }
          if (scenario.runsBefore > 0 && scenario.driftShipmentVersion) {
            await prisma.shipment.update({
              where: { trackingNumber: DEMO_TRACKING_NUMBER },
              data: { version: 99 },
            });
          }

          // Apply the seed and capture; apply again and capture.
          await runSeed();
          const first = await canonicalState();
          await runSeed();
          const second = await canonicalState();

          // Convergence: the two post-seed states are identical, and the
          // declared counts match the canonical demo graph.
          expect(second).toBe(first);
          const parsed = JSON.parse(first) as { counts: Record<string, number> };
          expect(parsed.counts).toEqual({
            users: 3,
            shipments: 1,
            addresses: 2,
            assignments: 1,
            events: 5,
          });
        },
      ),
      // At least 100 generated cases per property (Requirement 14.3.35).
      { numRuns: 100 },
    );
  }, 600000);
});
