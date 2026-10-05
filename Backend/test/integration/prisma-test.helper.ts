import { PrismaClient } from '@prisma/client';

/**
 * Shared helpers for PostgreSQL integration tests. The test database is a
 * disposable PostgreSQL 16 instance addressed by DATABASE_URL; migrations are
 * applied before the suite runs (see package script integration setup).
 */

export function createTestPrisma(): PrismaClient {
  return new PrismaClient();
}

const ALL_TABLES = [
  'courier_locations',
  'notifications',
  'delivery_events',
  'assignments',
  'addresses',
  'shipments',
  'refresh_tokens',
  'couriers',
  'customers',
  'audit_records',
  'users',
];

/** Truncate every domain table, resetting identity, between tests. */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const list = ALL_TABLES.map((t) => `"${t}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

export { ALL_TABLES };
