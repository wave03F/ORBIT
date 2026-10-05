import { Global, Module } from '@nestjs/common';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import { READINESS_PROBE } from '../health/readiness-probe.port';
import { PrismaService } from './prisma.service';
import { PrismaTransactionRunner } from './prisma-transaction.runner';
import { PrismaReadinessProbe } from './prisma-readiness.probe';

/**
 * Global persistence module (Task 2.8). Exposes the Prisma lifecycle service,
 * the transaction runner behind its port, and the PostgreSQL-backed readiness
 * probe that overrides the Phase 1 default via the shared READINESS_PROBE token.
 */
@Global()
@Module({
  providers: [
    PrismaService,
    PrismaTransactionRunner,
    { provide: TRANSACTION_RUNNER, useExisting: PrismaTransactionRunner },
    { provide: READINESS_PROBE, useClass: PrismaReadinessProbe },
  ],
  exports: [PrismaService, PrismaTransactionRunner, TRANSACTION_RUNNER, READINESS_PROBE],
})
export class PersistenceModule {}
