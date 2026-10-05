import { IsIn, IsISO8601, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApplicationError } from '../../common/errors/application-error';

export const ANALYTICS_BUCKETS = ['day', 'week', 'month'] as const;
export type AnalyticsBucket = (typeof ANALYTICS_BUCKETS)[number];

/** Shared analytics query values (Requirement 9.2.1–9.2.2). */
export class AnalyticsQueryDto {
  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'from must be a timezone-aware RFC 3339 timestamp' })
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'to must be a timezone-aware RFC 3339 timestamp' })
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64, { message: 'timezone must be at most 64 characters' })
  timezone?: string;
}

/** The shipment endpoint additionally accepts a bucket (Requirement 9.2.1). */
export class ShipmentAnalyticsQueryDto extends AnalyticsQueryDto {
  @IsOptional()
  @IsIn(ANALYTICS_BUCKETS, {
    message: `bucket must be one of: ${ANALYTICS_BUCKETS.join(', ')}`,
  })
  bucket?: AnalyticsBucket;
}

/** Maximum elapsed interval accepted by any analytics endpoint (9.2.6). */
export const MAX_INTERVAL_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ResolvedAnalyticsQuery {
  readonly from: Date;
  readonly to: Date;
  readonly timezone: string;
  readonly bucket: AnalyticsBucket;
}

/** True when the runtime time-zone database recognizes the name. */
export function isRecognizedTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve analytics query values once per request (Requirements 9.2.3–9.2.6):
 * `to` defaults to receipt time, `from` to exactly 30 elapsed days earlier,
 * timezone to UTC, and bucket to day. Every interval uses `[from, to)`.
 */
export function resolveAnalyticsQuery(
  query: ShipmentAnalyticsQueryDto,
  receivedAt: Date,
): ResolvedAnalyticsQuery {
  const to = query.to === undefined ? receivedAt : parseInstant(query.to, 'to');
  const from =
    query.from === undefined
      ? new Date(to.getTime() - 30 * DAY_MS)
      : parseInstant(query.from, 'from');

  if (from.getTime() >= to.getTime()) {
    throw validation('from', 'must be earlier than to');
  }
  if (to.getTime() - from.getTime() > MAX_INTERVAL_DAYS * DAY_MS) {
    throw validation('from', `interval must not exceed ${MAX_INTERVAL_DAYS} days`);
  }

  const timezone = query.timezone ?? 'UTC';
  if (!isRecognizedTimezone(timezone)) {
    throw validation('timezone', 'must be a recognized time-zone name');
  }

  return { from, to, timezone, bucket: query.bucket ?? 'day' };
}

/** Half-open interval membership used by every interval metric (9.2.7). */
export function withinInterval(value: Date, from: Date, to: Date): boolean {
  const time = value.getTime();
  return time >= from.getTime() && time < to.getTime();
}

/**
 * Round to the nearest hundredth with an exact half rounded upward
 * (Requirement 9.2.21). Operates on the scaled integer to avoid binary
 * floating-point drift at the half boundary.
 */
export function roundHalfUpHundredth(value: number): number {
  const scaled = value * 100;
  // Compensate for representations such as 2.675*100 = 267.49999999999997.
  const corrected = Number(scaled.toPrecision(12));
  return Math.floor(corrected + 0.5) / 100;
}

/** Status-to-lifecycle-timestamp map for outcome counts (Requirement 9.2.8). */
export const STATUS_TIMESTAMP_FIELD = {
  CREATED: 'createdAt',
  CONFIRMED: 'confirmedAt',
  ASSIGNED: 'assignedAt',
  PICKED_UP: 'pickedUpAt',
  IN_TRANSIT: 'inTransitAt',
  OUT_FOR_DELIVERY: 'outForDeliveryAt',
  DELIVERED: 'deliveredAt',
  DELIVERY_FAILED: 'deliveryFailedAt',
  CANCELLED: 'cancelledAt',
  RETURNED: 'returnedAt',
} as const;

export type AnalyticsStatus = keyof typeof STATUS_TIMESTAMP_FIELD;

/** Bucket field names in the shipment analytics response (Requirement 9.2.14). */
export const BUCKET_FIELD_FOR_STATUS: Record<AnalyticsStatus, string> = {
  CREATED: 'created',
  CONFIRMED: 'confirmed',
  ASSIGNED: 'assigned',
  PICKED_UP: 'pickedUp',
  IN_TRANSIT: 'inTransit',
  OUT_FOR_DELIVERY: 'outForDelivery',
  DELIVERED: 'delivered',
  DELIVERY_FAILED: 'deliveryFailed',
  CANCELLED: 'cancelled',
  RETURNED: 'returned',
};

function parseInstant(value: string, field: string): Date {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw validation(field, 'must be a timezone-aware RFC 3339 timestamp');
  }
  return parsed;
}

function validation(field: string, message: string): ApplicationError {
  return new ApplicationError('VALIDATION_ERROR', 'Invalid analytics query', {
    details: [{ field, message }],
  });
}
