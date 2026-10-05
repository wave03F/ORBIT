import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ShipmentScopeModule } from '../shipments/queries/shipment-scope.module';
import { EventsController } from './events.controller';
import { EventService } from './event.service';
import { EventSequenceWriter } from './event-sequence.writer';

/**
 * Delivery events module (Requirement 6.1). Exposes the shared
 * contiguous-sequence writer plus the manual-append and scoped collection
 * routes. ShipmentScopeModule supplies the shared Resource_Scope resolver.
 */
@Module({
  imports: [AuditModule, NotificationsModule, ShipmentScopeModule],
  controllers: [EventsController],
  providers: [EventSequenceWriter, EventService],
  exports: [EventSequenceWriter, EventService],
})
export class EventsModule {}
