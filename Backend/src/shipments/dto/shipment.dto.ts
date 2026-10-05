import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { trimValue } from '../../common/dto/list-query.dto';
import { IsSafeText } from '../../common/validation/safe-text.validator';

export const SERVICE_LEVELS = ['STANDARD', 'EXPRESS', 'SAME_DAY'] as const;
export type ServiceLevelValue = (typeof SERVICE_LEVELS)[number];

export const SHIPMENT_STATUSES = [
  'CREATED',
  'CONFIRMED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'DELIVERY_FAILED',
  'RETURNED',
] as const;
export type ShipmentStatusDtoValue = (typeof SHIPMENT_STATUSES)[number];

const trimUpper = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Address_Value (glossary). Every field is validated to its exact boundary. */
export class AddressValueDto {
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'contactName must not be empty' })
  @MaxLength(100, { message: 'contactName must be at most 100 characters' })
  contactName!: string;

  @Transform(trimValue)
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'contactPhone must be a valid E.164 number' })
  contactPhone!: string;

  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'line1 must not be empty' })
  @MaxLength(200, { message: 'line1 must be at most 200 characters' })
  line1!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsSafeText()
  @MaxLength(200, { message: 'line2 must be at most 200 characters' })
  line2?: string | null;

  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'city must not be empty' })
  @MaxLength(100, { message: 'city must be at most 100 characters' })
  city!: string;

  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'stateOrProvince must not be empty' })
  @MaxLength(100, { message: 'stateOrProvince must be at most 100 characters' })
  stateOrProvince!: string;

  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'postalCode must not be empty' })
  @MaxLength(20, { message: 'postalCode must be at most 20 characters' })
  postalCode!: string;

  @Transform(trimUpper)
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'countryCode must be an ISO 3166-1 alpha-2 code' })
  countryCode!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsSafeText()
  @MaxLength(500, { message: 'instructions must be at most 500 characters' })
  instructions?: string | null;
}

/** Package_Value (glossary). */
export class PackageValueDto {
  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'description must not be empty' })
  @MaxLength(500, { message: 'description must be at most 500 characters' })
  description!: string;

  @IsInt({ message: 'weightGrams must be an integer' })
  @Min(1, { message: 'weightGrams must be at least 1' })
  @Max(100000, { message: 'weightGrams must be at most 100000' })
  weightGrams!: number;

  @IsInt({ message: 'lengthMm must be an integer' })
  @Min(1, { message: 'lengthMm must be at least 1' })
  @Max(3000, { message: 'lengthMm must be at most 3000' })
  lengthMm!: number;

  @IsInt({ message: 'widthMm must be an integer' })
  @Min(1, { message: 'widthMm must be at least 1' })
  @Max(3000, { message: 'widthMm must be at most 3000' })
  widthMm!: number;

  @IsInt({ message: 'heightMm must be an integer' })
  @Min(1, { message: 'heightMm must be at least 1' })
  @Max(3000, { message: 'heightMm must be at most 3000' })
  heightMm!: number;

  @IsInt({ message: 'declaredValueCents must be an integer' })
  @Min(0, { message: 'declaredValueCents must be at least 0' })
  @Max(100000000, { message: 'declaredValueCents must be at most 100000000' })
  declaredValueCents!: number;

  @Transform(trimUpper)
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be an ISO 4217 code' })
  currency!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsSafeText()
  @MaxLength(500, { message: 'specialInstructions must be at most 500 characters' })
  specialInstructions?: string | null;
}

/**
 * Shipment_Create_Request: exactly serviceLevel, package, pickupAddress, and
 * deliveryAddress. Customer, courier, status, tracking number, lifecycle
 * timestamps, identifiers, and version are outside the allowlist so the global
 * whitelist pipe rejects them with 400 (Requirement 5.1.4).
 */
export class ShipmentCreateRequestDto {
  @IsIn(SERVICE_LEVELS, { message: `serviceLevel must be one of: ${SERVICE_LEVELS.join(', ')}` })
  serviceLevel!: ServiceLevelValue;

  // `@ValidateNested` alone does not reject a missing value, so each required
  // nested object also asserts presence; otherwise an omitted address would
  // pass validation and fail later in the service.
  @IsDefined({ message: 'package is required' })
  @ValidateNested()
  @Type(() => PackageValueDto)
  package!: PackageValueDto;

  @IsDefined({ message: 'pickupAddress is required' })
  @ValidateNested()
  @Type(() => AddressValueDto)
  pickupAddress!: AddressValueDto;

  @IsDefined({ message: 'deliveryAddress is required' })
  @ValidateNested()
  @Type(() => AddressValueDto)
  deliveryAddress!: AddressValueDto;
}

/**
 * Shipment_Update_Request: `version` plus a non-empty subset of serviceLevel,
 * package, pickupAddress, and deliveryAddress. The non-empty rule is enforced
 * in the service so this allowlist stays exact (Requirement 5.1.9).
 */
export class ShipmentUpdateRequestDto {
  @IsInt({ message: 'version must be an integer' })
  @Min(1, { message: 'version must be at least 1' })
  version!: number;

  @IsOptional()
  @IsIn(SERVICE_LEVELS, { message: `serviceLevel must be one of: ${SERVICE_LEVELS.join(', ')}` })
  serviceLevel?: ServiceLevelValue;

  @IsOptional()
  @ValidateNested()
  @Type(() => PackageValueDto)
  package?: PackageValueDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressValueDto)
  pickupAddress?: AddressValueDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressValueDto)
  deliveryAddress?: AddressValueDto;
}

/**
 * Status_Transition_Request: exactly status and version, with optional
 * reasonCode, note, and deliveredTo (glossary). `ASSIGNED` is rejected as a
 * target by the lifecycle policy (Requirement 5.3.2).
 */
export class StatusTransitionRequestDto {
  @IsIn(SHIPMENT_STATUSES, { message: 'status must be a valid shipment status' })
  status!: ShipmentStatusDtoValue;

  @IsInt({ message: 'version must be an integer' })
  @Min(1, { message: 'version must be at least 1' })
  version!: number;

  @IsOptional()
  @Transform(trimUpper)
  @IsString()
  @MaxLength(40, { message: 'reasonCode must be at most 40 characters' })
  reasonCode?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsSafeText()
  @MinLength(1, { message: 'note must not be empty when provided' })
  @MaxLength(500, { message: 'note must be at most 500 characters' })
  note?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'deliveredTo must not be empty when provided' })
  @MaxLength(100, { message: 'deliveredTo must be at most 100 characters' })
  deliveredTo?: string;
}

export const SHIPMENT_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'estimatedDeliveryAt',
  'status',
  'trackingNumber',
] as const;
export type ShipmentSortField = (typeof SHIPMENT_SORT_FIELDS)[number];

/** Shipment collection query with role-gated customerId/courierId filters. */
export class ShipmentListQueryDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number.parseInt(value, 10) : value,
  )
  @IsInt({ message: 'page must be an integer' })
  @Min(1, { message: 'page must be at least 1' })
  page?: number;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number.parseInt(value, 10) : value,
  )
  @IsInt({ message: 'limit must be an integer' })
  @Min(1, { message: 'limit must be at least 1' })
  @Max(100, { message: 'limit must be at most 100' })
  limit?: number;

  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'sortOrder must be asc or desc' })
  sortOrder?: 'asc' | 'desc';

  @IsOptional()
  @IsIn(SHIPMENT_SORT_FIELDS, {
    message: `sortBy must be one of: ${SHIPMENT_SORT_FIELDS.join(', ')}`,
  })
  sortBy?: ShipmentSortField;

  @IsOptional()
  @IsIn(SHIPMENT_STATUSES, { message: 'status must be a valid shipment status' })
  status?: ShipmentStatusDtoValue;

  @IsOptional()
  @IsIn(SERVICE_LEVELS, { message: `serviceLevel must be one of: ${SERVICE_LEVELS.join(', ')}` })
  serviceLevel?: ServiceLevelValue;

  @IsOptional()
  @Transform(trimUpper)
  @IsString()
  @Matches(/^ORB-[A-Z0-9]{12}$/, { message: 'trackingNumber must match ORB-XXXXXXXXXXXX' })
  trackingNumber?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdFrom must be an RFC 3339 timestamp' })
  createdFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'createdTo must be an RFC 3339 timestamp' })
  createdTo?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'estimatedDeliveryFrom must be an RFC 3339 timestamp' })
  estimatedDeliveryFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'estimatedDeliveryTo must be an RFC 3339 timestamp' })
  estimatedDeliveryTo?: string;

  // ADMIN-only filters; a non-ADMIN supplying either gets 400 (Requirement 5.2.6).
  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, {
    message: 'customerId must be a canonical UUID',
  })
  customerId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, {
    message: 'courierId must be a canonical UUID',
  })
  courierId?: string;
}

/** Canonical shipment path identifier. */
export class ShipmentIdParamDto {
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, {
    message: 'shipmentId must be a canonical UUID',
  })
  shipmentId!: string;
}
