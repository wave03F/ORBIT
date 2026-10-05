import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { CouriersController } from './couriers.controller';
import { CourierService } from './courier.service';

/** Couriers module (Requirement 4.3). */
@Module({
  imports: [AuthModule, AuditModule],
  controllers: [CouriersController],
  providers: [CourierService],
  exports: [CourierService],
})
export class CouriersModule {}
