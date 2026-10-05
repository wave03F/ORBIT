import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { IsSafeText } from '../../common/validation/safe-text.validator';
import { trimValue } from '../../common/dto/list-query.dto';

/**
 * The body is exactly `{}` or exactly `{ question: Safe_Text }` with 1 through
 * 500 characters after trimming. The global pipe rejects any unknown field
 * with HTTP 400 before the service runs (Requirements 12.1.10, 12.1.12).
 */
export class AiSummaryRequestDto {
  @IsOptional()
  @Transform(trimValue)
  @IsString({ message: 'question must be a string' })
  @IsSafeText()
  @MinLength(1, { message: 'question must not be empty when provided' })
  @MaxLength(500, { message: 'question must be at most 500 characters' })
  question?: string;
}
