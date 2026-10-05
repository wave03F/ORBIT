import { buildAuthResponse } from './auth-response';
import {
  toUserView,
  toCustomerView,
  toCourierView,
  UserRecordLike,
  CustomerRecordLike,
  CourierRecordLike,
} from './user-view';

/**
 * Deterministic unit specs for the auth view projections. These assert the
 * exact client-facing field set, ISO-8601 date serialization, null handling
 * for optional fields, and that credential/token-storage fields are
 * structurally absent from every projection.
 */

const CREATED = new Date('2026-01-01T10:00:00.000Z');
const UPDATED = new Date('2026-01-02T11:30:00.000Z');
const LOGIN = new Date('2026-01-03T12:45:00.000Z');

function baseUser(overrides: Partial<UserRecordLike> = {}): UserRecordLike {
  return {
    id: 'user-1',
    email: 'user@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    phone: '+15551234567',
    role: 'CUSTOMER',
    isActive: true,
    lastLoginAt: LOGIN,
    createdAt: CREATED,
    updatedAt: UPDATED,
    ...overrides,
  };
}

describe('toUserView', () => {
  it('projects the exact User_View field set with ISO date strings', () => {
    const view = toUserView(baseUser());
    expect(view).toEqual({
      id: 'user-1',
      email: 'user@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      phone: '+15551234567',
      role: 'CUSTOMER',
      isActive: true,
      lastLoginAt: LOGIN.toISOString(),
      createdAt: CREATED.toISOString(),
      updatedAt: UPDATED.toISOString(),
    });
  });

  it('serializes a null lastLoginAt as null', () => {
    const view = toUserView(baseUser({ lastLoginAt: null }));
    expect(view.lastLoginAt).toBeNull();
  });

  it('never exposes credential or token-storage fields', () => {
    const view = toUserView(baseUser()) as unknown as Record<string, unknown>;
    expect(view).not.toHaveProperty('passwordHash');
    expect(view).not.toHaveProperty('tokenVersion');
    expect(Object.keys(view).sort()).toEqual(
      [
        'createdAt',
        'email',
        'firstName',
        'id',
        'isActive',
        'lastLoginAt',
        'lastName',
        'phone',
        'role',
        'updatedAt',
      ].sort(),
    );
  });

  it('preserves each distinct role value', () => {
    expect(toUserView(baseUser({ role: 'COURIER' })).role).toBe('COURIER');
    expect(toUserView(baseUser({ role: 'ADMIN' })).role).toBe('ADMIN');
  });
});

describe('toCustomerView', () => {
  function customer(overrides: Partial<CustomerRecordLike> = {}): CustomerRecordLike {
    return {
      id: 'cust-1',
      companyName: 'Acme',
      createdAt: CREATED,
      updatedAt: UPDATED,
      ...overrides,
    };
  }

  it('nests a full User_View and projects customer fields', () => {
    const view = toCustomerView(customer(), baseUser());
    expect(view).toEqual({
      id: 'cust-1',
      user: toUserView(baseUser()),
      companyName: 'Acme',
      createdAt: CREATED.toISOString(),
      updatedAt: UPDATED.toISOString(),
    });
  });

  it('passes through a null companyName', () => {
    const view = toCustomerView(customer({ companyName: null }), baseUser());
    expect(view.companyName).toBeNull();
  });
});

describe('toCourierView', () => {
  function courier(overrides: Partial<CourierRecordLike> = {}): CourierRecordLike {
    return {
      id: 'cour-1',
      employeeCode: 'EMP-001',
      vehicleType: 'VAN',
      vehiclePlate: 'ABC-123',
      isAvailable: true,
      createdAt: CREATED,
      updatedAt: UPDATED,
      ...overrides,
    };
  }

  it('nests a full User_View and projects courier fields', () => {
    const view = toCourierView(courier(), baseUser({ role: 'COURIER' }));
    expect(view).toEqual({
      id: 'cour-1',
      user: toUserView(baseUser({ role: 'COURIER' })),
      employeeCode: 'EMP-001',
      vehicleType: 'VAN',
      vehiclePlate: 'ABC-123',
      isAvailable: true,
      createdAt: CREATED.toISOString(),
      updatedAt: UPDATED.toISOString(),
    });
  });

  it('passes through a null vehiclePlate and false availability', () => {
    const view = toCourierView(
      courier({ vehiclePlate: null, isAvailable: false }),
      baseUser({ role: 'COURIER' }),
    );
    expect(view.vehiclePlate).toBeNull();
    expect(view.isAvailable).toBe(false);
  });
});

describe('buildAuthResponse', () => {
  it('assembles an Auth_Response with a fixed Bearer token type', () => {
    const user = toUserView(baseUser());
    const response = buildAuthResponse({
      user,
      accessToken: 'access.jwt',
      refreshToken: 'refresh.jwt',
      accessExpiresIn: 900,
      refreshExpiresIn: 604800,
    });
    expect(response).toEqual({
      user,
      accessToken: 'access.jwt',
      refreshToken: 'refresh.jwt',
      tokenType: 'Bearer',
      accessExpiresIn: 900,
      refreshExpiresIn: 604800,
    });
  });
});
