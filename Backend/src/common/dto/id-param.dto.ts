import { IsUUID } from 'class-validator';
import { ApplicationError } from '../errors/application-error';

/** Canonical lowercase UUID-v4 pattern used for every path identifier. */
export const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A malformed path identifier must fail validation before any query runs. */
export function isCanonicalUuid(value: unknown): value is string {
  return typeof value === 'string' && CANONICAL_UUID.test(value);
}

export class CustomerIdParamDto {
  @IsUUID('4', { message: 'customerId must be a canonical UUID' })
  customerId!: string;
}

export class CourierIdParamDto {
  @IsUUID('4', { message: 'courierId must be a canonical UUID' })
  courierId!: string;
}

export class UserIdParamDto {
  @IsUUID('4', { message: 'userId must be a canonical UUID' })
  userId!: string;
}

/**
 * Reject a reversed inclusive date range with HTTP 400 VALIDATION_ERROR
 * (Requirement 1.3.14). Called by services before any collection query.
 */
export function assertDateRange(
  from: Date | undefined,
  to: Date | undefined,
  fromField: string,
  toField: string,
): void {
  if (from && to && from.getTime() > to.getTime()) {
    throw new ApplicationError('VALIDATION_ERROR', 'Invalid date range', {
      details: [{ field: fromField, message: `must not be later than ${toField}` }],
    });
  }
}
