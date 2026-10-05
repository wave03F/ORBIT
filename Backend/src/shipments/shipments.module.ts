import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { EventsModule } from '../events/events.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ShipmentsController } from './shipments.controller';
import { ShipmentService } from './shipment.service';
import { LifecycleService } from './lifecycle.service';
import { ShipmentScopeModule } from './queries/shipment-scope.module';
import { TrackingNumberGenerator } from './policies/shipment-identity.policy';

/**
 * Shipments module (Requirements 5.1–5.3). Lifecycle orchestration lives here
 * and invokes the event, notification, and audit writers inside one transaction
 * rather than those modules calling back into shipment services.
 */
@Module({
  imports: [AuditModule, EventsModule, NotificationsModule, ShipmentScopeModule],
  controllers: [ShipmentsController],
  providers: [ShipmentService, LifecycleService, TrackingNumberGenerator],
  exports: [ShipmentService, LifecycleService, ShipmentScopeModule],
})
export class ShipmentsModule {}
