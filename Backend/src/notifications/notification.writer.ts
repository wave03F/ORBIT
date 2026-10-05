import { Injectable } from '@nestjs/common';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';

export type NotificationTypeValue =
  | 'SHIPMENT_STATUS'
  | 'COURIER_ASSIGNMENT'
  | 'DELIVERY_EXCEPTION'
  | 'SYSTEM';

export interface RecipientSelection {
  readonly userId: string;
  readonly type: NotificationTypeValue;
}

/** Facts the pure selector needs to choose recipients. */
export interface RecipientFacts {
  readonly ownerUserId: string;
  /** Courier user on the assignment active before the change, when any. */
  readonly previousCourierUserId: string | null;
  /** Courier user on the assignment active after the change, when any. */
  readonly newCourierUserId: string | null;
  /** The user that initiated the operation. */
  readonly initiatorUserId: string;
  /** Every active ADMIN user id at commit time. */
  readonly activeAdminUserIds: readonly string[];
}

/**
 * Pure recipient/type selection for a committed status transition
 * (Requirement 6.2.3, 6.2.6). The owner always receives SHIPMENT_STATUS; the
 * courier on the previously active assignment also receives it when that
 * courier exists and differs from the initiator. A DELIVERY_FAILED target adds
 * DELIVERY_EXCEPTION for the owner and every active ADMIN.
 */
export function selectStatusTransitionRecipients(
  facts: RecipientFacts,
  target: string,
): readonly RecipientSelection[] {
  const selections: RecipientSelection[] = [{ userId: facts.ownerUserId, type: 'SHIPMENT_STATUS' }];

  if (
    facts.previousCourierUserId !== null &&
    facts.previousCourierUserId !== facts.initiatorUserId
  ) {
    selections.push({ userId: facts.previousCourierUserId, type: 'SHIPMENT_STATUS' });
  }

  if (target === 'DELIVERY_FAILED') {
    selections.push({ userId: facts.ownerUserId, type: 'DELIVERY_EXCEPTION' });
    for (const adminId of facts.activeAdminUserIds) {
      selections.push({ userId: adminId, type: 'DELIVERY_EXCEPTION' });
    }
  }

  return dedupe(selections);
}

/**
 * Recipients for a committed assignment (Requirement 6.2.4): the owner gets
 * SHIPMENT_STATUS and the newly assigned courier gets COURIER_ASSIGNMENT.
 */
export function selectAssignmentRecipients(facts: RecipientFacts): readonly RecipientSelection[] {
  const selections: RecipientSelection[] = [{ userId: facts.ownerUserId, type: 'SHIPMENT_STATUS' }];
  if (facts.newCourierUserId !== null) {
    selections.push({ userId: facts.newCourierUserId, type: 'COURIER_ASSIGNMENT' });
  }
  return dedupe(selections);
}

/**
 * Recipients for a committed reassignment (Requirement 6.2.5): owner gets
 * SHIPMENT_STATUS; both the previous and new courier get COURIER_ASSIGNMENT.
 */
export function selectReassignmentRecipients(facts: RecipientFacts): readonly RecipientSelection[] {
  const selections: RecipientSelection[] = [{ userId: facts.ownerUserId, type: 'SHIPMENT_STATUS' }];
  if (facts.previousCourierUserId !== null) {
    selections.push({ userId: facts.previousCourierUserId, type: 'COURIER_ASSIGNMENT' });
  }
  if (facts.newCourierUserId !== null) {
    selections.push({ userId: facts.newCourierUserId, type: 'COURIER_ASSIGNMENT' });
  }
  return dedupe(selections);
}

/**
 * Recipients for a committed manual EXCEPTION event (Requirement 6.2.7): owner
 * plus every active ADMIN. A manual NOTE produces none (Requirement 6.1.11).
 */
export function selectManualEventRecipients(
  facts: RecipientFacts,
  eventType: string,
): readonly RecipientSelection[] {
  if (eventType !== 'EXCEPTION') {
    return [];
  }
  const selections: RecipientSelection[] = [
    { userId: facts.ownerUserId, type: 'DELIVERY_EXCEPTION' },
  ];
  for (const adminId of facts.activeAdminUserIds) {
    selections.push({ userId: adminId, type: 'DELIVERY_EXCEPTION' });
  }
  return dedupe(selections);
}

function dedupe(selections: readonly RecipientSelection[]): RecipientSelection[] {
  const seen = new Set<string>();
  const result: RecipientSelection[] = [];
  for (const selection of selections) {
    const key = `${selection.userId}|${selection.type}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(selection);
    }
  }
  return result;
}

/** Deterministic event-derived deduplication key (Requirement 6.2.10). */
export function deduplicationKey(
  deliveryEventId: string,
  userId: string,
  type: NotificationTypeValue,
): string {
  return `event:${deliveryEventId}:recipient:${userId}:type:${type}`;
}

export interface NotificationContent {
  readonly title: string;
  readonly body: string;
}

export interface PersistNotificationsInput {
  readonly shipmentId: string;
  readonly deliveryEventId: string;
  readonly recipients: readonly RecipientSelection[];
  readonly content: (type: NotificationTypeValue) => NotificationContent;
}

export interface PersistedNotification {
  readonly id: string;
  readonly userId: string;
  readonly type: NotificationTypeValue;
  readonly title: string;
  readonly body: string;
  readonly shipmentId: string;
  readonly createdAt: Date;
  readonly readAt: Date | null;
}

/**
 * Persists event-derived notifications idempotently. The unique
 * deduplicationKey makes repeated or concurrent creation attempts converge on
 * exactly one row per (event, recipient, type) (Requirement 6.2.11).
 */
@Injectable()
export class NotificationWriter {
  async persist(
    tx: PrismaTransaction,
    input: PersistNotificationsInput,
  ): Promise<readonly PersistedNotification[]> {
    const created: PersistedNotification[] = [];
    for (const recipient of input.recipients) {
      const key = deduplicationKey(input.deliveryEventId, recipient.userId, recipient.type);
      const content = input.content(recipient.type);
      const row = await tx.notification.upsert({
        where: { deduplicationKey: key },
        // An existing row is left untouched; this keeps replay idempotent.
        update: {},
        create: {
          userId: recipient.userId,
          shipmentId: input.shipmentId,
          deliveryEventId: input.deliveryEventId,
          type: recipient.type,
          title: content.title,
          body: content.body,
          deduplicationKey: key,
        },
        select: {
          id: true,
          userId: true,
          type: true,
          title: true,
          body: true,
          shipmentId: true,
          createdAt: true,
          readAt: true,
        },
      });
      created.push({
        id: row.id,
        userId: row.userId,
        type: row.type as NotificationTypeValue,
        title: row.title,
        body: row.body,
        shipmentId: row.shipmentId ?? input.shipmentId,
        createdAt: row.createdAt,
        readAt: row.readAt,
      });
    }
    return created;
  }
}
