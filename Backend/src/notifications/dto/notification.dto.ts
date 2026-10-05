import { Transform } from 'class-transformer';
import { IsIn, IsISO8601, IsOptional, Matches } from 'class-validator';
import { ListQueryDto, toStrictBoolean } from '../../common/dto/list-query.dto';
import { IsBoolean } from 'class-validator';

export const NOTIFICATION_TYPES = [
  'SHIPMENT_STATUS',
  'COURIER_ASSIGNMENT',
  'DELIVERY_EXCEPTION',
  'SYSTEM',
] as const;
export type NotificationTypeDtoValue = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_SORT_FIELDS = ['createdAt', 'readAt', 'type'] as const;
export type NotificationSortField = (typeof NOTIFICATION_SORT_FIELDS)[number];

/** Notification collection query (Requirements 6.2.13–6.2.15). */
export class NotificationListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(NOTIFICATION_SORT_FIELDS, {
    message: `sortBy must be one of: ${NOTIFICATION_SORT_FIELDS.join(', ')}`,
  })
  sortBy?: NotificationSortField;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'unread must be true or false' })
  unread?: boolean;

  @IsOptional()
  @IsIn(NOTIFICATION_TYPES, { message: 'type must be a valid notification type' })
  type?: NotificationTypeDtoValue;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdFrom must be an RFC 3339 timestamp' })
  createdFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdTo must be an RFC 3339 timestamp' })
  createdTo?: string;
}

/** Canonical notification path identifier (Requirement 6.2.20). */
export class NotificationIdParamDto {
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, {
    message: 'notificationId must be a canonical UUID',
  })
  notificationId!: string;
}
