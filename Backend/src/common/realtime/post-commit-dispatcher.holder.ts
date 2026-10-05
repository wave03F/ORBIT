import { Injectable, Logger } from '@nestjs/common';
import type { Committed, PostCommitDispatcher } from '../contracts/transaction';

/**
 * Holds the active post-commit dispatcher. The transaction runner lives in the
 * persistence layer while the dispatcher lives in the realtime layer, so this
 * holder breaks the module dependency without weakening the ordering guarantee:
 * dispatch happens only after a successful commit, from one place.
 *
 * Until the realtime module registers an implementation, dispatch is a no-op,
 * which keeps non-realtime phases and unit tests independent.
 */
@Injectable()
export class PostCommitDispatcherHolder implements PostCommitDispatcher {
  private readonly logger = new Logger(PostCommitDispatcherHolder.name);
  private delegate: PostCommitDispatcher | null = null;

  register(dispatcher: PostCommitDispatcher): void {
    this.delegate = dispatcher;
  }

  async dispatch(commit: Committed<unknown>): Promise<void> {
    if (!this.delegate) {
      return;
    }
    try {
      await this.delegate.dispatch(commit);
    } catch (error) {
      // A post-commit failure never compensates committed state; REST remains
      // the authoritative recovery source (Requirement 6.3.10).
      this.logger.warn(`Post-commit dispatch failed: ${(error as Error).message}`);
    }
  }
}
