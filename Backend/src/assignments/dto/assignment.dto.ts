import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ListQueryDto, toStrictBoolean, trimValue } from '../../common/dto/list-query.dto';
import { IsSafeText } from '../../common/validation/safe-text.validator';
import { SHIPMENT_STATUSES } from '../../shipments/dto/shipment.dto';
import type { ShipmentStatusDtoValue } from '../../shipments/dto/shipment.dto';

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Assignment body: exactly `{ courierId, version }` (Requirement 7.1.1). */
export class AssignRequestDto {
  @IsString()
  @Matches(CANONICAL_UUID, { message: 'courierId must be a canonical UUID' })
  courierId!: string;

  @IsInt({ message: 'version must be an integer' })
  @Min(1, { message: 'version must be at least 1' })
  version!: number;
}

/**
 * Reassignment body: exactly `{ courierId, version, reason }` with the reason
 * carrying 1 through 500 characters after Safe_Text trimming
 * (Requirements 7.1.1–7.1.2).
 */
export class ReassignRequestDto {
  @IsString()
  @Matches(CANONICAL_UUID, { message: 'courierId must be a canonical UUID' })
  courierId!: string;

  @IsInt({ message: 'version must be an integer' })
  @Min(1, { message: 'version must be at least 1' })
  version!: number;

  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'reason must not be empty' })
  @MaxLength(500, { message: 'reason must be at most 500 characters' })
  reason!: string;
}

/** Allowed courier assignment sort fields (Requirement 7.1.24). */
export const COURIER_ASSIGNMENT_SORT_FIELDS = ['assignedAt', 'updatedAt', 'status'] as const;
export type CourierAssignmentSortField = (typeof COURIER_ASSIGNMENT_SORT_FIELDS)[number];

/** COURIER own-assignment collection query (Requirements 7.1.22–7.1.25). */
export class CourierAssignmentQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(COURIER_ASSIGNMENT_SORT_FIELDS, {
    message: `sortBy must be one of: ${COURIER_ASSIGNMENT_SORT_FIELDS.join(', ')}`,
  })
  sortBy?: CourierAssignmentSortField;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'active must be true or false' })
  active?: boolean;

  @IsOptional()
  @IsIn(SHIPMENT_STATUSES, { message: 'status must be a valid shipment status' })
  status?: ShipmentStatusDtoValue;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'assignedFrom must be an RFC 3339 timestamp' })
  assignedFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'assignedTo must be an RFC 3339 timestamp' })
  assignedTo?: string;
}
