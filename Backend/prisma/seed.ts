import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { resolveSeedConfig, SeedConfig, SeedConfigError } from './seed-config';
import { reconcileSeed } from './seed-reconcile';

const BCRYPT_COST = 12;
// Fixed advisory lock key for the seed so concurrent seed runs serialize.
const SEED_ADVISORY_KEY = 42_000_001;

async function main(): Promise<void> {
  // Validate configuration BEFORE opening a transaction (Requirement 2.3.10).
  let config: SeedConfig;
  try {
    config = resolveSeedConfig(process.env);
  } catch (error) {
    if (error instanceof SeedConfigError) {
      // eslint-disable-next-line no-console
      console.error(`Seed configuration invalid: ${error.message}`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(
      async (tx) => {
        // Serialize concurrent seed invocations with a fixed advisory lock.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SEED_ADVISORY_KEY}::int)`;
        await reconcileSeed(tx, config, (plaintext) => bcrypt.hash(plaintext, BCRYPT_COST));
      },
      // Password hashing uses bcrypt cost 12, so several seconds inside the
      // transaction are normal. The default 5 s interactive limit is too low.
      { isolationLevel: 'Serializable', maxWait: 15_000, timeout: 120_000 },
    );
    // eslint-disable-next-line no-console
    console.log('Seed completed successfully.');
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Seed failed: ${(error as Error).message}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
