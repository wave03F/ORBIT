import { translatePersistenceError } from './persistence-error.translator';
import { ApplicationError } from '../common/errors/application-error';

describe('translatePersistenceError', () => {
  it('maps Prisma P2002 unique to DUPLICATE_RESOURCE', () => {
    const result = translatePersistenceError({ code: 'P2002', meta: { target: ['email'] } });
    expect(result).toBeInstanceOf(ApplicationError);
    expect(result?.code).toBe('DUPLICATE_RESOURCE');
    expect(result?.httpStatus).toBe(409);
  });

  it('maps Prisma P2002 on the active-assignment constraint to ASSIGNMENT_CONFLICT', () => {
    const result = translatePersistenceError({
      code: 'P2002',
      meta: { target: 'assignments_one_active_per_shipment_uq' },
    });
    expect(result?.code).toBe('ASSIGNMENT_CONFLICT');
  });

  it('maps Prisma P2003 foreign key to RESOURCE_NOT_FOUND', () => {
    const result = translatePersistenceError({ code: 'P2003' });
    expect(result?.code).toBe('RESOURCE_NOT_FOUND');
    expect(result?.httpStatus).toBe(404);
  });

  it('maps Prisma P2004 constraint to VALIDATION_ERROR', () => {
    const result = translatePersistenceError({ code: 'P2004' });
    expect(result?.code).toBe('VALIDATION_ERROR');
    expect(result?.httpStatus).toBe(400);
  });

  it('maps Prisma P2025 to RESOURCE_NOT_FOUND', () => {
    expect(translatePersistenceError({ code: 'P2025' })?.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('maps raw PG 23505 unique to DUPLICATE_RESOURCE', () => {
    const result = translatePersistenceError({ code: '23505', constraint: 'users_email_key' });
    expect(result?.code).toBe('DUPLICATE_RESOURCE');
  });

  it('maps raw PG 23505 on active-assignment constraint to ASSIGNMENT_CONFLICT', () => {
    const result = translatePersistenceError({
      code: '23505',
      constraint: 'assignments_one_active_per_shipment_uq',
    });
    expect(result?.code).toBe('ASSIGNMENT_CONFLICT');
  });

  it('maps raw PG 23503 foreign key to RESOURCE_NOT_FOUND', () => {
    expect(translatePersistenceError({ code: '23503' })?.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('maps raw PG 23514 check to VALIDATION_ERROR', () => {
    expect(translatePersistenceError({ code: '23514' })?.code).toBe('VALIDATION_ERROR');
  });

  it('returns null for an unrecognized error', () => {
    expect(translatePersistenceError(new Error('boom'))).toBeNull();
    expect(translatePersistenceError({ code: 'P9999' })).toBeNull();
    expect(translatePersistenceError(null)).toBeNull();
  });
});
