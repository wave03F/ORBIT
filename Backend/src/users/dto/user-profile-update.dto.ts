import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { trimValue } from '../../common/dto/list-query.dto';

/**
 * User_Profile_Update: any non-empty subset of firstName, lastName, and phone.
 * Email, role, activity, token version, and credentials are deliberately
 * outside the allowlist, so the global whitelist pipe rejects them with 400
 * (Requirements 4.1.3, 4.1.6). The "at least one field" rule is enforced by
 * the service so this allowlist stays exactly three properties.
 */
export class UserProfileUpdateDto {
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'firstName must not be empty' })
  @MaxLength(100, { message: 'firstName must be at most 100 characters' })
  firstName?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1, { message: 'lastName must not be empty' })
  @MaxLength(100, { message: 'lastName must be at most 100 characters' })
  lastName?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'phone must be a valid E.164 number' })
  phone?: string;
}
