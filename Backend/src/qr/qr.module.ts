import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ShipmentScopeModule } from '../shipments/queries/shipment-scope.module';
import { QrController, QrResolveController } from './qr.controller';
import { QrService } from './qr.service';

/** Local QR generation and controlled resolution module (Requirement 10.1). */
@Module({
  imports: [AuditModule, ShipmentScopeModule],
  controllers: [QrController, QrResolveController],
  providers: [QrService],
  exports: [QrService],
})
export class QrModule {}
