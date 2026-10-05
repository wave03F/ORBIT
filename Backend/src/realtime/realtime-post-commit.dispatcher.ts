import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Committed, PostCommitDispatcher } from '../common/contracts/transaction';
import { PostCommitDispatcherHolder } from '../common/realtime/post-commit-dispatcher.holder';
import { TrackingGateway } from './tracking.gateway';
import { eventNameForKind } from './subscription.contract';

/**
 * Dispatches already-committed realtime emissions (Requirements 8.2.8–8.2.11).
 * Scope revocations are applied first so a socket that lost shipment scope
 * cannot receive a later broadcast. A failed broadcast only logs a sanitized
 * warning: committed database state is never compensated, and persisted REST
 * resources remain the authoritative recovery source.
 */
@Injectable()
export class RealtimePostCommitDispatcher implements PostCommitDispatcher, OnModuleInit {
  private readonly logger = new Logger(RealtimePostCommitDispatcher.name);

  constructor(
    private readonly gateway: TrackingGateway,
    private readonly holder: PostCommitDispatcherHolder,
  ) {}

  /** Register with the global holder so the transaction runner can dispatch. */
  onModuleInit(): void {
    this.holder.register(this);
  }

  async dispatch(commit: Committed<unknown>): Promise<void> {
    for (const revocation of commit.scopeRevocations) {
      try {
        await this.gateway.evictRoom(revocation.room, [revocation.userId]);
      } catch (error) {
        this.logger.warn(`Scope revocation failed: ${(error as Error).message}`);
      }
    }

    for (const emission of commit.realtime) {
      const event = eventNameForKind(emission.kind);
      if (!event) {
        continue;
      }
      try {
        this.gateway.emitToRoom(emission.room, event, emission.payload);
      } catch (error) {
        this.logger.warn(`Realtime broadcast failed for ${event}: ${(error as Error).message}`);
      }
    }
  }
}
