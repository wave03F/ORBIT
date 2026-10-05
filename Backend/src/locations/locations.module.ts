import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ShipmentScopeModule } from '../shipments/queries/shipment-scope.module';
import { LocationsController } from './locations.controller';
import { LocationService } from './location.service';

/** Exact courier location module (Requirement 7.2). */
@Module({
  imports: [AuditModule, ShipmentScopeModule],
  controllers: [LocationsController],
  providers: [LocationService],
  exports: [LocationService],
})
export class LocationsModule {}
