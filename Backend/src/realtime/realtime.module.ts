import { Module } from '@nestjs/common';
import { POST_COMMIT_DISPATCHER } from '../common/contracts/transaction';
import { AuthModule } from '../auth/auth.module';
import { ShipmentScopeModule } from '../shipments/queries/shipment-scope.module';
import { TrackingGateway } from './tracking.gateway';
import { SocketSessionRegistry } from './socket-session.registry';
import { RealtimePostCommitDispatcher } from './realtime-post-commit.dispatcher';

/**
 * Authenticated realtime module (Requirement 8.1–8.2). Exposes the `/tracking`
 * gateway, the socket session registry, and the post-commit dispatcher bound to
 * the shared POST_COMMIT_DISPATCHER port.
 */
@Module({
  imports: [AuthModule, ShipmentScopeModule],
  providers: [
    SocketSessionRegistry,
    TrackingGateway,
    RealtimePostCommitDispatcher,
    { provide: POST_COMMIT_DISPATCHER, useExisting: RealtimePostCommitDispatcher },
  ],
  exports: [TrackingGateway, SocketSessionRegistry, POST_COMMIT_DISPATCHER],
})
export class RealtimeModule {}
