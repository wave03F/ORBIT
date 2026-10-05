import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationWriter } from './notification.writer';
import { NotificationService } from './notification.service';

/**
 * Notifications module (Requirement 6.2). Exposes the idempotent event-derived
 * writer used by shipment, event, and assignment transactions, plus the
 * authenticated read and read-state routes. Version 1 sends no email, SMS,
 * mobile push, web push, or external provider request.
 */
@Module({
  controllers: [NotificationsController],
  providers: [NotificationWriter, NotificationService],
  exports: [NotificationWriter, NotificationService],
})
export class NotificationsModule {}
