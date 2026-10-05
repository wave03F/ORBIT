import { ApplicationError, StableErrorCode } from '../common/errors/application-error';

/**
 * Translate Prisma/PostgreSQL constraint errors into stable ApplicationError
 * codes (Requirements 2.2.26-2.2.29). Raw SQL, Prisma internals, and database
 * detail never cross the boundary.
 *
 * - Unique on normalized email/phone/employee code/tracking number -> 409 DUPLICATE_RESOURCE
 * - Partial unique on active assignment -> 409 ASSIGNMENT_CONFLICT
 * - CHECK constraint / trigger check_violation -> 400 VALIDATION_ERROR
 * - Foreign key violation -> 404 RESOURCE_NOT_FOUND
 */

interface PrismaKnownError {
  code?: string;
  meta?: Record<string, unknown>;
  message?: string;
}

interface PgError {
  code?: string;
  constraint?: string;
  message?: string;
}

/** Constraint names (or Prisma P2002 target keys) that indicate an
 * active-assignment partial-unique clash. Prisma reports the partial unique
 * index on assignments as the column target `shipment_id`. */
const ASSIGNMENT_CONFLICT_CONSTRAINTS = new Set([
  'assignments_one_active_per_shipment_uq',
  'shipment_id',
]);

/** Unique constraints that map to DUPLICATE_RESOURCE. */
const DUPLICATE_CONSTRAINTS = new Set([
  'users_email_key',
  'users_phone_key',
  'couriers_employee_code_key',
  'couriers_user_id_key',
  'customers_user_id_key',
  'shipments_tracking_number_key',
  'refresh_tokens_jti_key',
  'refresh_tokens_token_hash_key',
  'notifications_deduplication_key_key',
  'delivery_events_shipment_id_sequence_key',
  'addresses_shipment_id_kind_key',
]);

export function translatePersistenceError(error: unknown): ApplicationError | null {
  // Prisma known-request errors (P2002 unique, P2003 FK, P2004 constraint).
  const prismaError = asPrismaError(error);
  if (prismaError) {
    const translated = translatePrisma(prismaError);
    if (translated) {
      return translated;
    }
  }

  // Raw PostgreSQL error codes (23505 unique, 23503 FK, 23514 check).
  const pgError = asPgError(error);
  if (pgError) {
    const translated = translatePg(pgError);
    if (translated) {
      return translated;
    }
  }

  return null;
}

function translatePrisma(error: PrismaKnownError): ApplicationError | null {
  switch (error.code) {
    case 'P2002': {
      const target = constraintTarget(error.meta);
      return duplicateOrAssignment(target);
    }
    case 'P2003':
      return new ApplicationError('RESOURCE_NOT_FOUND', 'A referenced resource was not found');
    case 'P2004':
      return new ApplicationError('VALIDATION_ERROR', 'A database constraint was violated');
    case 'P2025':
      return new ApplicationError('RESOURCE_NOT_FOUND', 'The requested resource was not found');
    default:
      return null;
  }
}

function translatePg(error: PgError): ApplicationError | null {
  switch (error.code) {
    case '23505':
      return duplicateOrAssignment(error.constraint);
    case '23503':
      return new ApplicationError('RESOURCE_NOT_FOUND', 'A referenced resource was not found');
    case '23514':
      return new ApplicationError('VALIDATION_ERROR', 'A database constraint was violated');
    default:
      return null;
  }
}

function duplicateOrAssignment(constraint: string | undefined): ApplicationError {
  if (constraint && ASSIGNMENT_CONFLICT_CONSTRAINTS.has(constraint)) {
    return new ApplicationError('ASSIGNMENT_CONFLICT', 'An active assignment already exists');
  }
  const code: StableErrorCode = 'DUPLICATE_RESOURCE';
  return new ApplicationError(code, 'A resource with the same unique value already exists');
}

function constraintTarget(meta: Record<string, unknown> | undefined): string | undefined {
  if (!meta) {
    return undefined;
  }
  const target = meta.target;
  if (typeof target === 'string') {
    return target;
  }
  if (Array.isArray(target)) {
    // Prisma reports column lists; normalize to a joined constraint-like key.
    return target.join('_');
  }
  return undefined;
}

function asPrismaError(error: unknown): PrismaKnownError | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const candidate = error as { code?: unknown; meta?: unknown; clientVersion?: unknown };
  if (typeof candidate.code === 'string' && candidate.code.startsWith('P')) {
    return {
      code: candidate.code,
      meta:
        typeof candidate.meta === 'object' && candidate.meta !== null
          ? (candidate.meta as Record<string, unknown>)
          : undefined,
    };
  }
  return null;
}

function asPgError(error: unknown): PgError | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const candidate = error as { code?: unknown; constraint?: unknown };
  if (typeof candidate.code === 'string' && /^\d{5}$/.test(candidate.code)) {
    return {
      code: candidate.code,
      constraint: typeof candidate.constraint === 'string' ? candidate.constraint : undefined,
    };
  }
  return null;
}

export { DUPLICATE_CONSTRAINTS, ASSIGNMENT_CONFLICT_CONSTRAINTS };
