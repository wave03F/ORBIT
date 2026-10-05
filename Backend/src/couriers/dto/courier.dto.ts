import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsDefined,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsStrongPassword } from '../../common/validation/strong-password.validator';
import { ListQueryDto, toStrictBoolean, trimValue } from '../../common/dto/list-query.dto';

const trimUpper = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const trimLower = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export const VEHICLE_TYPES = ['BICYCLE', 'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK'] as const;
export type VehicleTypeValue = (typeof VEHICLE_TYPES)[number];

/**
 * Courier_Create_Request: exactly email, password, firstName, lastName, phone,
 * employeeCode, vehicleType, and optional vehiclePlate (glossary).
 */
export class CourierCreateRequestDto {
  @Transform(trimLower)
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254, { message: 'email must be at most 254 characters' })
  email!: string;

  @IsString()
  @IsStrongPassword()
  password!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'firstName must not be empty' })
  @MaxLength(100, { message: 'firstName must be at most 100 characters' })
  firstName!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'lastName must not be empty' })
  @MaxLength(100, { message: 'lastName must be at most 100 characters' })
  lastName!: string;

  @Transform(trimValue)
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'phone must be a valid E.164 number' })
  phone!: string;

  @Transform(trimUpper)
  @IsString()
  @Matches(/^ORB-C-[A-Z0-9]{6}$/, { message: 'employeeCode must match ORB-C-XXXXXX' })
  employeeCode!: string;

  @IsIn(VEHICLE_TYPES, { message: `vehicleType must be one of: ${VEHICLE_TYPES.join(', ')}` })
  vehicleType!: VehicleTypeValue;

  @IsOptional()
  @Transform(trimUpper)
  @IsString()
  @MinLength(2, { message: 'vehiclePlate must be at least 2 characters' })
  @MaxLength(20, { message: 'vehiclePlate must be at most 20 characters' })
  vehiclePlate?: string;
}

/**
 * Courier_Update_Request: any non-empty subset of employeeCode, vehicleType,
 * and vehiclePlate. The non-empty rule is enforced in the service so this
 * allowlist stays exactly three properties (Requirement 4.3.12).
 */
export class CourierUpdateRequestDto {
  @IsOptional()
  @Transform(trimUpper)
  @IsString()
  @Matches(/^ORB-C-[A-Z0-9]{6}$/, { message: 'employeeCode must match ORB-C-XXXXXX' })
  employeeCode?: string;

  @IsOptional()
  @IsIn(VEHICLE_TYPES, { message: `vehicleType must be one of: ${VEHICLE_TYPES.join(', ')}` })
  vehicleType?: VehicleTypeValue;

  @IsOptional()
  @Transform(trimUpper)
  @IsString()
  @MinLength(2, { message: 'vehiclePlate must be at least 2 characters' })
  @MaxLength(20, { message: 'vehiclePlate must be at most 20 characters' })
  vehiclePlate?: string;
}

/** Exactly `{ isAvailable: boolean }` (Requirement 4.3.5–4.3.6). */
export class CourierAvailabilityDto {
  @IsDefined({ message: 'isAvailable is required' })
  @IsBoolean({ message: 'isAvailable must be a boolean' })
  isAvailable!: boolean;
}

/** Exactly `{ isActive: boolean }` (Requirement 4.3.16). */
export class UserStatusDto {
  @IsDefined({ message: 'isActive is required' })
  @IsBoolean({ message: 'isActive must be a boolean' })
  isActive!: boolean;
}

export const COURIER_SORT_FIELDS = [
  'createdAt',
  'employeeCode',
  'firstName',
  'isAvailable',
] as const;
export type CourierSortField = (typeof COURIER_SORT_FIELDS)[number];

/** ADMIN courier collection query (Requirement 4.3.8–4.3.10). */
export class CourierListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(COURIER_SORT_FIELDS, {
    message: `sortBy must be one of: ${COURIER_SORT_FIELDS.join(', ')}`,
  })
  sortBy?: CourierSortField;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'isActive must be true or false' })
  isActive?: boolean;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'isAvailable must be true or false' })
  isAvailable?: boolean;

  @IsOptional()
  @IsIn(VEHICLE_TYPES, { message: `vehicleType must be one of: ${VEHICLE_TYPES.join(', ')}` })
  vehicleType?: VehicleTypeValue;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'createdFrom must be a valid date-time' })
  createdFrom?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'createdTo must be a valid date-time' })
  createdTo?: Date;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'search must be at least 1 character after trimming' })
  @MaxLength(100, { message: 'search must be at most 100 characters' })
  search?: string;
}
