import { Module } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';

/** ADMIN-only aggregate analytics module (Requirement 9.2). */
@Module({
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
