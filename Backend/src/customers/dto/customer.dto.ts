import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { ListQueryDto, toStrictBoolean, trimValue } from '../../common/dto/list-query.dto';

/**
 * Customer_Update: exactly `companyName`, which is either null or Safe_Text
 * through 150 characters. `companyName` must be present — omitting it is a
 * validation failure (Requirement 4.2.3).
 */
export class CustomerUpdateDto {
  @IsDefined({ message: 'companyName is required and may be null' })
  @ValidateIf((_o, value) => value !== null)
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'companyName must not be empty when provided' })
  @MaxLength(150, { message: 'companyName must be at most 150 characters' })
  companyName!: string | null;
}

/** Allowed customer collection sort fields (Requirement 4.2.8). */
export const CUSTOMER_SORT_FIELDS = ['createdAt', 'email', 'firstName', 'companyName'] as const;
export type CustomerSortField = (typeof CUSTOMER_SORT_FIELDS)[number];

/**
 * ADMIN customer collection query: List_Query plus the declared filters
 * `isActive`, `createdFrom`, `createdTo`, and `search` (Requirement 4.2.6–4.2.8).
 */
export class CustomerListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(CUSTOMER_SORT_FIELDS, {
    message: `sortBy must be one of: ${CUSTOMER_SORT_FIELDS.join(', ')}`,
  })
  sortBy?: CustomerSortField;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'isActive must be true or false' })
  isActive?: boolean;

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
