import { Controller, Get } from '@nestjs/common';
import { ApplicationError } from '../common/errors/application-error';
import { PublicRoute } from '../common/decorators/auth.decorators';
import { HealthService, LivenessView, ReadinessView } from './health.service';

@Controller('health')
@PublicRoute()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** Liveness: HTTP 200 with alive status, never queries dependencies. */
  @Get()
  liveness(): LivenessView {
    return this.health.liveness();
  }

  /**
   * Readiness: HTTP 200 when the database is up and migrations match,
   * otherwise HTTP 503 DATABASE_UNAVAILABLE with a database status that
   * discloses no server detail (Requirements 1.3.18–1.3.19, 1.3.21).
   */
  @Get('ready')
  async readiness(): Promise<ReadinessView> {
    const result = await this.health.readiness();
    if (result.ok) {
      return result.view;
    }
    throw new ApplicationError('DATABASE_UNAVAILABLE', 'Service dependencies are not ready', {
      details: [{ field: 'database', message: result.database }],
    });
  }
}
