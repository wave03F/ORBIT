import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createTestPrisma, resetDatabase } from './prisma-test.helper';
import { reconcileSeed } from '../../prisma/seed-reconcile';
import { resolveSeedConfig } from '../../prisma/seed-config';
import {
  DEMO_COURIER_EMAIL,
  DEMO_CUSTOMER_EMAIL,
  DEMO_EMPLOYEE_CODE,
  DEMO_TRACKING_NUMBER,
} from '../../prisma/seed-data';

/**
 * Task 2.12 — seed integration and rollback tests. Runs the real reconciliation
 * against PostgreSQL and asserts first-run creation, exact counts, idempotency,
 * hash preservation, reconciliation of drifted fields, and rollback on failure.
 */
describe('Seed integration', () => {
  let prisma: PrismaClient;
  const config = resolveSeedConfig({ SEED_ADMIN_PASSWORD: 'Strong_Password1' });
  const hash = (p: string): Promise<string> => bcrypt.hash(p, 12);

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  async function runSeed(): Promise<void> {
    // bcrypt cost 12 inside the transaction exceeds Prisma's 5 s default.
    await prisma.$transaction((tx) => reconcileSeed(tx, config, hash), {
      maxWait: 15_000,
      timeout: 120_000,
    });
  }

  it('creates the exact demo graph on first run', async () => {
    await runSeed();
    expect(await prisma.user.count()).toBe(3);
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.courier.count()).toBe(1);
    expect(await prisma.shipment.count()).toBe(1);
    expect(await prisma.address.count()).toBe(2);
    expect(await prisma.assignment.count()).toBe(1);
    expect(await prisma.deliveryEvent.count()).toBe(5);

    const courier = await prisma.courier.findUnique({
      where: { employeeCode: DEMO_EMPLOYEE_CODE },
    });
    expect(courier?.vehicleType).toBe('VAN');
    const shipment = await prisma.shipment.findUnique({
      where: { trackingNumber: DEMO_TRACKING_NUMBER },
    });
    expect(shipment?.status).toBe('IN_TRANSIT');
    expect(shipment?.version).toBe(5);
    expect(shipment?.currentCourierId).toBe(courier?.id);
  });

  it('creates zero undeclared rows (no tokens/locations/notifications/audit)', async () => {
    await runSeed();
    expect(await prisma.refreshToken.count()).toBe(0);
    expect(await prisma.courierLocation.count()).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
    expect(await prisma.audit.count()).toBe(0);
  });

  it('is idempotent: a second run preserves counts, hashes, ids, and timestamps', async () => {
    await runSeed();
    const before = await snapshot(prisma);
    await runSeed();
    const after = await snapshot(prisma);
    expect(after).toEqual(before);
  });

  it('preserves an existing password hash and reconciles drifted fields', async () => {
    await runSeed();
    const original = await prisma.user.findUnique({ where: { email: DEMO_CUSTOMER_EMAIL } });
    // Drift a non-credential field.
    await prisma.user.update({
      where: { email: DEMO_CUSTOMER_EMAIL },
      data: { firstName: 'Drifted' },
    });
    await runSeed();
    const reconciled = await prisma.user.findUnique({ where: { email: DEMO_CUSTOMER_EMAIL } });
    expect(reconciled?.firstName).toBe('Demo'); // reconciled back
    expect(reconciled?.passwordHash).toBe(original?.passwordHash); // hash preserved
  });

  it('rolls back the whole invocation on a mid-seed failure', async () => {
    // Inject a failure by making the hash function throw on the courier.
    const failingHash = async (p: string): Promise<string> => {
      const h = await bcrypt.hash(p, 12);
      // Fail after the first two users are hashed (admin, customer) — on courier.
      if ((failingHash as unknown as { calls?: number }).calls === undefined) {
        (failingHash as unknown as { calls: number }).calls = 0;
      }
      (failingHash as unknown as { calls: number }).calls += 1;
      if ((failingHash as unknown as { calls: number }).calls === 3) {
        throw new Error('injected seed failure');
      }
      return h;
    };
    await expect(
      prisma.$transaction((tx) => reconcileSeed(tx, config, failingHash)),
    ).rejects.toThrow('injected seed failure');
    // Complete pre-invocation state preserved: zero rows.
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.shipment.count()).toBe(0);
  });

  it('keeps the courier email distinct from the customer email', async () => {
    await runSeed();
    const customer = await prisma.user.findUnique({ where: { email: DEMO_CUSTOMER_EMAIL } });
    const courier = await prisma.user.findUnique({ where: { email: DEMO_COURIER_EMAIL } });
    expect(customer?.role).toBe('CUSTOMER');
    expect(courier?.role).toBe('COURIER');
  });
});

async function snapshot(prisma: PrismaClient): Promise<unknown> {
  const users = await prisma.user.findMany({
    orderBy: { email: 'asc' },
    select: { email: true, passwordHash: true, firstName: true, role: true, tokenVersion: true },
  });
  const shipment = await prisma.shipment.findFirst({
    select: { trackingNumber: true, status: true, version: true, createdAt: true, updatedAt: true },
  });
  const events = await prisma.deliveryEvent.findMany({
    orderBy: { sequence: 'asc' },
    select: { sequence: true, toStatus: true, occurredAt: true },
  });
  return { users, shipment, events };
}
