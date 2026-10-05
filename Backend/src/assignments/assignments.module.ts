import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { EventsModule } from '../events/events.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AssignmentsController } from './assignments.controller';
import { CourierAssignmentsController } from './courier-assignments.controller';
import { AssignmentService } from './assignment.service';

/** Assignment module (Requirement 7.1). */
@Module({
  imports: [AuditModule, EventsModule, NotificationsModule],
  controllers: [AssignmentsController, CourierAssignmentsController],
  providers: [AssignmentService],
  exports: [AssignmentService],
})
export class AssignmentsModule {}
