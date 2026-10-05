import { IsISO8601, IsNumber, IsOptional, Max, Min } from 'class-validator';

/**
 * Location_Update_Request: exactly latitude, longitude, accuracyMeters,
 * recordedAt, and optional headingDegrees and speedMetersPerSecond, each within
 * the Courier_Location_Record range (glossary, Requirement 7.2.1). Fractional
 * digit limits are enforced by the database numeric precision.
 */
export class LocationUpdateRequestDto {
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: 'latitude must be a number' })
  @Min(-90, { message: 'latitude must be at least -90' })
  @Max(90, { message: 'latitude must be at most 90' })
  latitude!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: 'longitude must be a number' })
  @Min(-180, { message: 'longitude must be at least -180' })
  @Max(180, { message: 'longitude must be at most 180' })
  longitude!: number;

  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'accuracyMeters must be a number' },
  )
  @Min(0, { message: 'accuracyMeters must be at least 0' })
  @Max(10000, { message: 'accuracyMeters must be at most 10000' })
  accuracyMeters!: number;

  @IsISO8601({ strict: true }, { message: 'recordedAt must be an RFC 3339 timestamp' })
  recordedAt!: string;

  @IsOptional()
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'headingDegrees must be a number' },
  )
  @Min(0, { message: 'headingDegrees must be at least 0' })
  @Max(359.99, { message: 'headingDegrees must be less than 360' })
  headingDegrees?: number;

  @IsOptional()
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'speedMetersPerSecond must be a number' },
  )
  @Min(0, { message: 'speedMetersPerSecond must be at least 0' })
  @Max(100, { message: 'speedMetersPerSecond must be at most 100' })
  speedMetersPerSecond?: number;
}

/** Exact_Location_View: exactly these keys (glossary). */
export interface ExactLocationView {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracyMeters: number;
  readonly headingDegrees: number | null;
  readonly speedMetersPerSecond: number | null;
  readonly recordedAt: string;
}
