import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AdminController } from './admin.controller';
import { AdminUserService } from './admin-user.service';
import { AdminQueryService } from './admin-query.service';

/** Administration module (Requirements 4.3.16–4.3.23, 9.1–9.2). */
@Module({
  imports: [AuthModule, AuditModule, AnalyticsModule],
  controllers: [AdminController],
  providers: [AdminUserService, AdminQueryService],
  exports: [AdminUserService, AdminQueryService],
})
export class AdminModule {}
