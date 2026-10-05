import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { IsStrongPassword } from '../../common/validation/strong-password.validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const trimLower = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/**
 * Register_Request: exactly email, password, firstName, lastName, phone, and
 * optional companyName (glossary). The global ValidationPipe runs with
 * whitelist + forbidNonWhitelisted, so any field outside this allowlist — such
 * as `role`, `isActive`, or `tokenVersion` — is rejected with 400
 * (Requirement 3.3.8).
 */
export class RegisterRequestDto {
  @Transform(trimLower)
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254, { message: 'email must be at most 254 characters' })
  email!: string;

  // Password whitespace is significant; it is intentionally not trimmed.
  @IsString()
  @IsStrongPassword()
  password!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'firstName must not be empty' })
  @MaxLength(100, { message: 'firstName must be at most 100 characters' })
  firstName!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'lastName must not be empty' })
  @MaxLength(100, { message: 'lastName must be at most 100 characters' })
  lastName!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'phone must be a valid E.164 number' })
  phone!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'companyName must not be empty when provided' })
  @MaxLength(150, { message: 'companyName must be at most 150 characters' })
  companyName?: string;
}
