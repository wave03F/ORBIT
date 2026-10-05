import { Transform } from 'class-transformer';
import { IsIn, IsISO8601, IsOptional, MaxLength, MinLength } from 'class-validator';
import { ListQueryDto, trimValue } from '../../common/dto/list-query.dto';
import { IsSafeText } from '../../common/validation/safe-text.validator';

/** Manual events are restricted to NOTE or EXCEPTION (Requirement 6.1.1). */
export const MANUAL_EVENT_TYPES = ['NOTE', 'EXCEPTION'] as const;
export type ManualEventType = (typeof MANUAL_EVENT_TYPES)[number];

/** Every delivery event type, used by the collection filter. */
export const DELIVERY_EVENT_TYPES = [
  'STATUS_CHANGED',
  'ASSIGNMENT',
  'REASSIGNMENT',
  'NOTE',
  'EXCEPTION',
  'PROOF_OF_DELIVERY',
] as const;
export type DeliveryEventTypeValue = (typeof DELIVERY_EVENT_TYPES)[number];

export const EVENT_VISIBILITIES = ['PUBLIC', 'INTERNAL'] as const;
export type EventVisibilityValue = (typeof EVENT_VISIBILITIES)[number];

/**
 * Manual_Event_Request: exactly type, description, and visibility, with optional
 * locationText and occurredAt (glossary). The occurrence-time window is checked
 * in the service against server receipt time (Requirement 6.1.6–6.1.7).
 */
export class ManualEventRequestDto {
  @IsIn(MANUAL_EVENT_TYPES, {
    message: `type must be one of: ${MANUAL_EVENT_TYPES.join(', ')}`,
  })
  type!: ManualEventType;

  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'description must not be empty' })
  @MaxLength(500, { message: 'description must be at most 500 characters' })
  description!: string;

  @IsIn(EVENT_VISIBILITIES, {
    message: `visibility must be one of: ${EVENT_VISIBILITIES.join(', ')}`,
  })
  visibility!: EventVisibilityValue;

  @IsOptional()
  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'locationText must not be empty when provided' })
  @MaxLength(200, { message: 'locationText must be at most 200 characters' })
  locationText?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'occurredAt must be an RFC 3339 timestamp' })
  occurredAt?: string;
}

/** Allowed event collection sort fields (Requirement 6.1.21). */
export const EVENT_SORT_FIELDS = ['sequence', 'occurredAt'] as const;
export type EventSortField = (typeof EVENT_SORT_FIELDS)[number];

/** Event collection query: List_Query plus the declared filters (6.1.20). */
export class EventListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(EVENT_SORT_FIELDS, { message: `sortBy must be one of: ${EVENT_SORT_FIELDS.join(', ')}` })
  sortBy?: EventSortField;

  @IsOptional()
  @IsIn(DELIVERY_EVENT_TYPES, { message: 'type must be a valid delivery event type' })
  type?: DeliveryEventTypeValue;

  @IsOptional()
  @IsIn(EVENT_VISIBILITIES, { message: 'visibility must be PUBLIC or INTERNAL' })
  visibility?: EventVisibilityValue;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'occurredFrom must be an RFC 3339 timestamp' })
  occurredFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'occurredTo must be an RFC 3339 timestamp' })
  occurredTo?: string;
}
