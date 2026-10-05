import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ListQueryDto, toStrictBoolean, trimValue } from '../../common/dto/list-query.dto';

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const ROLES = ['CUSTOMER', 'COURIER', 'ADMIN'] as const;
export type RoleValue = (typeof ROLES)[number];

/** Allowed admin user collection sort fields (Requirement 9.1.3). */
export const ADMIN_USER_SORT_FIELDS = [
  'createdAt',
  'email',
  'firstName',
  'role',
  'isActive',
] as const;
export type AdminUserSortField = (typeof ADMIN_USER_SORT_FIELDS)[number];

/** ADMIN user collection query (Requirements 9.1.1–9.1.4). */
export class AdminUserListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(ADMIN_USER_SORT_FIELDS, {
    message: `sortBy must be one of: ${ADMIN_USER_SORT_FIELDS.join(', ')}`,
  })
  sortBy?: AdminUserSortField;

  @IsOptional()
  @IsIn(ROLES, { message: `role must be one of: ${ROLES.join(', ')}` })
  role?: RoleValue;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'isActive must be true or false' })
  isActive?: boolean;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdFrom must be an RFC 3339 timestamp' })
  createdFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdTo must be an RFC 3339 timestamp' })
  createdTo?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'search must be at least 1 character after trimming' })
  @MaxLength(100, { message: 'search must be at most 100 characters' })
  search?: string;
}

/** Allowed audit collection sort fields (Requirement 9.1.9). */
export const AUDIT_SORT_FIELDS = ['createdAt', 'action', 'entityType'] as const;
export type AuditSortField = (typeof AUDIT_SORT_FIELDS)[number];

/** ADMIN audit-log collection query (Requirements 9.1.8–9.1.10). */
export class AuditLogQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(AUDIT_SORT_FIELDS, { message: `sortBy must be one of: ${AUDIT_SORT_FIELDS.join(', ')}` })
  sortBy?: AuditSortField;

  @IsOptional()
  @IsString()
  @Matches(CANONICAL_UUID, { message: 'actorUserId must be a canonical UUID' })
  actorUserId?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'action must not be empty' })
  @MaxLength(100, { message: 'action must be at most 100 characters' })
  action?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'entityType must not be empty' })
  @MaxLength(80, { message: 'entityType must be at most 80 characters' })
  entityType?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'entityId must not be empty' })
  @MaxLength(100, { message: 'entityId must be at most 100 characters' })
  entityId?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'requestId must not be empty' })
  @MaxLength(100, { message: 'requestId must be at most 100 characters' })
  requestId?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdFrom must be an RFC 3339 timestamp' })
  createdFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdTo must be an RFC 3339 timestamp' })
  createdTo?: string;
}
