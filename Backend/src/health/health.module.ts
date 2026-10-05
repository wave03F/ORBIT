import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

/**
 * Health module. The READINESS_PROBE token is provided globally by
 * PersistenceModule (PostgreSQL-backed). HealthService injects it through the
 * shared token, so no local probe binding is needed once persistence is wired.
 */
@Module({
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
