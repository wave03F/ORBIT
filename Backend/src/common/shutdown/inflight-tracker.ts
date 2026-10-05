import { Injectable } from '@nestjs/common';

/**
 * Tracks in-flight HTTP work so graceful shutdown can wait for completion and
 * reject newly entered work while draining (Requirement 1.2.27).
 */
@Injectable()
export class InflightTracker {
  private inflight = 0;
  private draining = false;

  get isDraining(): boolean {
    return this.draining;
  }

  get inflightCount(): number {
    return this.inflight;
  }

  beginDraining(): void {
    this.draining = true;
  }

  enter(): void {
    this.inflight += 1;
  }

  exit(): void {
    if (this.inflight > 0) {
      this.inflight -= 1;
    }
  }
}
