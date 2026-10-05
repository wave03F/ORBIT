/**
 * Administrative audit projection (Requirements 9.1.11–9.1.12). The response is
 * limited to exactly these keys; `ipAddress` and `userAgent` are deliberately
 * excluded even though they are persisted, and before/after state is already
 * sanitized at write time by the AuditWriter.
 */
export interface AuditItemView {
  readonly id: string;
  readonly actorUserId: string | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly requestId: string;
  readonly beforeState: unknown;
  readonly afterState: unknown;
  readonly createdAt: string;
}

export interface AuditRowLike {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  requestId: string;
  beforeState: unknown;
  afterState: unknown;
  createdAt: Date;
}

/** Explicit Prisma selection matching the administrative allowlist. */
export const AUDIT_ITEM_SELECT = {
  id: true,
  actorUserId: true,
  action: true,
  entityType: true,
  entityId: true,
  requestId: true,
  beforeState: true,
  afterState: true,
  createdAt: true,
} as const;

export function toAuditItemView(row: AuditRowLike): AuditItemView {
  return {
    id: row.id,
    actorUserId: row.actorUserId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    requestId: row.requestId,
    beforeState: row.beforeState ?? null,
    afterState: row.afterState ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
