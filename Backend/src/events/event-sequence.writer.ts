import { Injectable } from '@nestjs/common';
import { PrismaTransaction, advisoryXactLock } from '../persistence/prisma-transaction.runner';

/** Advisory-lock namespace for per-shipment event sequencing. */
const EVENT_SEQUENCE_NAMESPACE = 7001;

export interface AppendEventInput {
  readonly shipmentId: string;
  readonly type:
    | 'STATUS_CHANGED'
    | 'ASSIGNMENT'
    | 'REASSIGNMENT'
    | 'NOTE'
    | 'EXCEPTION'
    | 'PROOF_OF_DELIVERY';
  readonly fromStatus?: string | null;
  readonly toStatus?: string | null;
  readonly description: string;
  readonly reasonCode?: string | null;
  readonly locationText?: string | null;
  readonly visibility: 'PUBLIC' | 'INTERNAL';
  readonly actorUserId: string | null;
  readonly occurredAt: Date;
}

export interface AppendedEvent {
  readonly id: string;
  readonly sequence: number;
}

/**
 * The single writer for Delivery_Event_Record rows. Every producer acquires the
 * same per-shipment transaction-scoped advisory lock before reading the maximum
 * sequence, so committed sequences are contiguous and a rollback leaves no gap
 * (Requirements 6.1.13–6.1.15).
 */
@Injectable()
export class EventSequenceWriter {
  /** Lock the shipment's sequence key for the remainder of the transaction. */
  async lock(tx: PrismaTransaction, shipmentId: string): Promise<void> {
    await advisoryXactLock(tx, EVENT_SEQUENCE_NAMESPACE, shipmentId);
  }

  /** Append one event at the next contiguous sequence. Assumes `lock` ran. */
  async append(tx: PrismaTransaction, input: AppendEventInput): Promise<AppendedEvent> {
    const highest = await tx.deliveryEvent.findFirst({
      where: { shipmentId: input.shipmentId },
      orderBy: { sequence: 'desc' },
      select: { sequence: true },
    });
    const sequence = (highest?.sequence ?? 0) + 1;

    const created = await tx.deliveryEvent.create({
      data: {
        shipmentId: input.shipmentId,
        sequence,
        type: input.type,
        fromStatus: (input.fromStatus ?? null) as never,
        toStatus: (input.toStatus ?? null) as never,
        description: input.description,
        reasonCode: input.reasonCode ?? null,
        locationText: input.locationText ?? null,
        visibility: input.visibility,
        actorUserId: input.actorUserId,
        occurredAt: input.occurredAt,
      },
      select: { id: true, sequence: true },
    });
    return { id: created.id, sequence: created.sequence };
  }
}

export { EVENT_SEQUENCE_NAMESPACE };
