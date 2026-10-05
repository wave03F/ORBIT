import { Injectable } from '@nestjs/common';
import { Admission, SlidingWindowLimiter } from '../ports/rate-limiter.port';

interface WindowEntry {
  receipts: number[];
  lastTouchedMs: number;
}

/**
 * Process-local sliding-window limiter. Receipts are kept sorted ascending.
 * Idle keys are pruned to bound memory. Version 1 is single-process, so this
 * needs no shared store; a future multi-process deployment would swap in a
 * shared adapter behind the same port.
 */
@Injectable()
export class InMemorySlidingWindowLimiter<K = string> implements SlidingWindowLimiter<K> {
  private readonly windows = new Map<K, WindowEntry>();
  private readonly maxKeys: number;

  constructor(maxKeys = 100_000) {
    this.maxKeys = maxKeys;
  }

  admit(key: K, nowMs: number, limit: number, windowMs: number): Admission {
    const entry = this.prunedEntry(key, nowMs, windowMs);
    if (entry.receipts.length < limit) {
      entry.receipts.push(nowMs);
      entry.lastTouchedMs = nowMs;
      this.windows.set(key, entry);
      this.enforceCapacity();
      return { allowed: true };
    }
    return { allowed: false, retryAfterSeconds: this.retryAfter(entry, nowMs, windowMs) };
  }

  inspect(key: K, nowMs: number, limit: number, windowMs: number): Admission {
    const existing = this.windows.get(key);
    if (!existing) {
      return { allowed: true };
    }
    const active = existing.receipts.filter((t) => t > nowMs - windowMs);
    if (active.length < limit) {
      return { allowed: true };
    }
    const oldest = active[0] as number;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)),
    };
  }

  clear(key: K): void {
    this.windows.delete(key);
  }

  /**
   * Drop every recorded window. Tests reset transport rate-limit state between
   * independently executable cases (Requirement 14.1.4).
   */
  reset(): void {
    this.windows.clear();
  }

  private prunedEntry(key: K, nowMs: number, windowMs: number): WindowEntry {
    const existing = this.windows.get(key);
    if (!existing) {
      return { receipts: [], lastTouchedMs: nowMs };
    }
    existing.receipts = existing.receipts.filter((t) => t > nowMs - windowMs);
    return existing;
  }

  private retryAfter(entry: WindowEntry, nowMs: number, windowMs: number): number {
    const oldest = entry.receipts[0];
    if (oldest === undefined) {
      return 1;
    }
    return Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
  }

  private enforceCapacity(): void {
    if (this.windows.size <= this.maxKeys) {
      return;
    }
    // Evict the least-recently-touched key.
    let oldestKey: K | undefined;
    let oldestTouched = Number.POSITIVE_INFINITY;
    for (const [key, entry] of this.windows.entries()) {
      if (entry.lastTouchedMs < oldestTouched) {
        oldestTouched = entry.lastTouchedMs;
        oldestKey = key;
      }
    }
    if (oldestKey !== undefined) {
      this.windows.delete(oldestKey);
    }
  }
}
