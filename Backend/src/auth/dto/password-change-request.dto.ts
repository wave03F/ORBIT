import { IsString, MaxLength, MinLength } from 'class-validator';
import { IsStrongPassword } from '../../common/validation/strong-password.validator';

/**
 * Password_Change_Request: exactly `currentPassword` (non-empty, ≤72 chars) and
 * `newPassword` as Strong_Password (glossary). Neither value is trimmed.
 */
export class PasswordChangeRequestDto {
  @IsString()
  @MinLength(1, { message: 'currentPassword must not be empty' })
  @MaxLength(72, { message: 'currentPassword must be at most 72 characters' })
  currentPassword!: string;

  @IsString()
  @IsStrongPassword()
  newPassword!: string;
}
