/**
 * Snapshot the seeded demo graph, or compare against a previous snapshot.
 *
 * Verifies the idempotence that Requirement 2.3 demands: a second seed must
 * preserve identifiers, counts, password hashes, relationships, and timestamps.
 *
 *   node scripts/seed-snapshot.mjs save     # write .seed-snapshot.json
 *   node scripts/seed-snapshot.mjs compare  # diff against that file
 */
import { PrismaClient } from '@prisma/client';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const backendRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const snapshotPath = join(backendRoot, '.seed-snapshot.json');

if (!process.env.DATABASE_URL) {
  const envPath = join(backendRoot, '.env');
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split('\n')) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  }
}

const mode = process.argv[2] ?? 'save';
const prisma = new PrismaClient();

try {
  const snapshot = {
    users: await prisma.user.findMany({
      orderBy: { email: 'asc' },
      select: {
        id: true,
        email: true,
        role: true,
        passwordHash: true,
        tokenVersion: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    customers: await prisma.customer.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, companyName: true, createdAt: true, updatedAt: true },
    }),
    couriers: await prisma.courier.findMany({
      orderBy: { employeeCode: 'asc' },
      select: { id: true, employeeCode: true, createdAt: true, updatedAt: true },
    }),
    shipments: await prisma.shipment.findMany({
      orderBy: { trackingNumber: 'asc' },
      select: {
        id: true,
        trackingNumber: true,
        status: true,
        version: true,
        currentCourierId: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    addresses: await prisma.address.findMany({
      orderBy: { kind: 'asc' },
      select: { id: true, kind: true, city: true, createdAt: true, updatedAt: true },
    }),
    assignments: await prisma.assignment.findMany({
      orderBy: { assignedAt: 'asc' },
      select: { id: true, courierId: true, assignedAt: true, endedAt: true, endReason: true },
    }),
    events: await prisma.deliveryEvent.findMany({
      orderBy: { sequence: 'asc' },
      select: { id: true, sequence: true, type: true, occurredAt: true, createdAt: true },
    }),
  };

  const counts = Object.fromEntries(
    Object.entries(snapshot).map(([key, rows]) => [key, rows.length]),
  );
  console.log(`counts: ${JSON.stringify(counts)}`);

  const serialized = JSON.stringify(snapshot, null, 0);

  if (mode === 'save') {
    writeFileSync(snapshotPath, serialized, 'utf8');
    console.log('snapshot: saved');
  } else {
    if (!existsSync(snapshotPath)) {
      console.error('snapshot: no saved snapshot to compare against.');
      process.exit(2);
    }
    const previous = readFileSync(snapshotPath, 'utf8');
    if (previous === serialized) {
      console.log('snapshot: identical — seed is idempotent');
    } else {
      // Report which collection drifted rather than dumping credentials.
      const before = JSON.parse(previous);
      for (const key of Object.keys(snapshot)) {
        const same = JSON.stringify(before[key]) === JSON.stringify(snapshot[key]);
        console.log(`${same ? 'ok  ' : 'FAIL'} ${key}`);
      }
      process.exit(1);
    }
  }
} finally {
  await prisma.$disconnect();
}
