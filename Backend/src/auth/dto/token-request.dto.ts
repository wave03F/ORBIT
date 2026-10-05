import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Token_Request: exactly `refreshToken` as a non-empty string of at most 4096
 * characters (glossary). Used by refresh and logout.
 */
export class TokenRequestDto {
  @IsString()
  @MinLength(1, { message: 'refreshToken must not be empty' })
  @MaxLength(4096, { message: 'refreshToken must be at most 4096 characters' })
  refreshToken!: string;
}
