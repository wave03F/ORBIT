import { plainToInstance } from 'class-transformer';
import { validateSync, ValidationError } from 'class-validator';
import { ListQueryDto, toBase10Int, toStrictBoolean, trimValue } from './list-query.dto';
import {
  CourierIdParamDto,
  CustomerIdParamDto,
  UserIdParamDto,
  assertDateRange,
  isCanonicalUuid,
} from './id-param.dto';
import { ShipmentCreateRequestDto, ShipmentIdParamDto } from '../../shipments/dto/shipment.dto';
import { StatusTransitionRequestDto } from '../../shipments/dto/shipment.dto';
import { AssignRequestDto, ReassignRequestDto } from '../../assignments/dto/assignment.dto';
import { LocationUpdateRequestDto } from '../../locations/dto/location.dto';
import { ManualEventRequestDto } from '../../events/dto/event.dto';
import { NotificationIdParamDto } from '../../notifications/dto/notification.dto';
import { QrResolveRequestDto } from '../../qr/dto/qr.dto';
import { AiSummaryRequestDto } from '../../ai/dto/ai.dto';
import { CustomerUpdateDto } from '../../customers/dto/customer.dto';
import { CourierCreateRequestDto, UserStatusDto } from '../../couriers/dto/courier.dto';
import { AdminUserListQueryDto, AuditLogQueryDto } from '../../admin/dto/admin.dto';
import { AnalyticsQueryDto, ShipmentAnalyticsQueryDto } from '../../analytics/dto/analytics.dto';

const UUID = '11111111-1111-4111-8111-111111111111';

/** Transform and validate a plain payload exactly as the global pipe does. */
function check<T extends object>(
  cls: new () => T,
  payload: Record<string, unknown>,
): { instance: T; errors: ValidationError[] } {
  const instance = plainToInstance(cls, payload, { enableImplicitConversion: false });
  const errors = validateSync(instance as object, {
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
  });
  return { instance, errors };
}

function propertiesInError(errors: ValidationError[]): string[] {
  return errors.map((error) => error.property).sort();
}

describe('transform helpers', () => {
  it('parses only base-10 integers', () => {
    expect(toBase10Int({ value: '42' })).toBe(42);
    expect(toBase10Int({ value: 42 })).toBe(42);
    expect(toBase10Int({ value: '0042' })).toBe(42);
    expect(toBase10Int({ value: undefined })).toBeUndefined();
    for (const bad of ['0x10', '4.5', '', ' ', '1e3', 'abc', '+5', '--5']) {
      expect(typeof toBase10Int({ value: bad })).not.toBe('number');
    }
  });

  it('parses only the exact boolean literals', () => {
    expect(toStrictBoolean({ value: 'true' })).toBe(true);
    expect(toStrictBoolean({ value: 'false' })).toBe(false);
    expect(toStrictBoolean({ value: true })).toBe(true);
    expect(toStrictBoolean({ value: undefined })).toBeUndefined();
    for (const bad of ['TRUE', 'yes', '1', '0', '']) {
      expect(typeof toStrictBoolean({ value: bad })).not.toBe('boolean');
    }
  });

  it('trims only string values', () => {
    expect(trimValue({ value: '  a  ' })).toBe('a');
    expect(trimValue({ value: 5 })).toBe(5);
    expect(trimValue({ value: undefined })).toBeUndefined();
    expect(trimValue({ value: null })).toBeNull();
  });
});

describe('ListQueryDto', () => {
  it('accepts valid pagination and sort values', () => {
    const { instance, errors } = check(ListQueryDto, {
      page: '2',
      limit: '50',
      sortOrder: 'asc',
    });
    expect(errors).toEqual([]);
    expect(instance.page).toBe(2);
    expect(instance.limit).toBe(50);
  });

  it('accepts an empty query', () => {
    expect(check(ListQueryDto, {}).errors).toEqual([]);
  });

  it.each([
    ['page zero', { page: '0' }],
    ['page negative', { page: '-1' }],
    ['page non-integer', { page: '1.5' }],
    ['limit zero', { limit: '0' }],
    ['limit above maximum', { limit: '101' }],
    ['sortOrder unknown', { sortOrder: 'sideways' }],
    ['unknown property', { nope: '1' }],
  ])('rejects %s', (_label, payload) => {
    expect(check(ListQueryDto, payload).errors.length).toBeGreaterThan(0);
  });
});

describe('id parameter DTOs', () => {
  it.each([
    ['CustomerIdParamDto', CustomerIdParamDto, 'customerId'],
    ['CourierIdParamDto', CourierIdParamDto, 'courierId'],
    ['UserIdParamDto', UserIdParamDto, 'userId'],
    ['ShipmentIdParamDto', ShipmentIdParamDto, 'shipmentId'],
    ['NotificationIdParamDto', NotificationIdParamDto, 'notificationId'],
  ])('accepts a canonical UUID for %s', (_label, cls, field) => {
    const { errors } = check(cls as new () => object, { [field]: UUID });
    expect(errors).toEqual([]);
  });

  it.each([
    'not-a-uuid',
    '',
    '11111111111141118111111111111111',
    '11111111-1111-4111-8111-11111111111',
    `${UUID} `,
    '11111111-1111-4111-8111-11111111111G',
  ])('rejects the malformed identifier %s', (value) => {
    expect(check(ShipmentIdParamDto, { shipmentId: value }).errors.length).toBeGreaterThan(0);
  });

  it('recognizes UUID version 4 values and rejects other shapes', () => {
    expect(isCanonicalUuid(UUID)).toBe(true);
    // The check matches the `@IsUUID('4')` validator used by the param DTOs,
    // which is case-insensitive, so both cases are accepted consistently.
    expect(isCanonicalUuid(UUID.toUpperCase())).toBe(true);
    expect(isCanonicalUuid('nope')).toBe(false);
    expect(isCanonicalUuid('')).toBe(false);
    expect(isCanonicalUuid(123)).toBe(false);
    expect(isCanonicalUuid(null)).toBe(false);
    // A version-1 UUID is not accepted.
    expect(isCanonicalUuid('11111111-1111-1111-8111-111111111111')).toBe(false);
  });

  it('accepts an ordered date range and rejects a reversed one', () => {
    const earlier = new Date('2026-01-01T00:00:00Z');
    const later = new Date('2026-02-01T00:00:00Z');
    expect(() => assertDateRange(earlier, later, 'from', 'to')).not.toThrow();
    expect(() => assertDateRange(later, earlier, 'from', 'to')).toThrow();
    // Equal bounds are accepted; only a reversed range is rejected.
    expect(() => assertDateRange(earlier, earlier, 'from', 'to')).not.toThrow();
    expect(() => assertDateRange(undefined, later, 'from', 'to')).not.toThrow();
    expect(() => assertDateRange(earlier, undefined, 'from', 'to')).not.toThrow();
    expect(() => assertDateRange(undefined, undefined, 'from', 'to')).not.toThrow();
  });
});

describe('ShipmentCreateRequestDto', () => {
  const address = {
    contactName: 'Pickup Contact',
    contactPhone: '+15550000001',
    line1: '1 Example Street',
    city: 'Austin',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
  };
  const valid = {
    serviceLevel: 'EXPRESS',
    pickupAddress: address,
    deliveryAddress: { ...address, city: 'Dallas', postalCode: '75201' },
    package: {
      description: 'Demo parcel',
      weightGrams: 1500,
      lengthMm: 300,
      widthMm: 200,
      heightMm: 150,
      declaredValueCents: 2500,
      currency: 'USD',
    },
  };

  it('accepts a complete valid body', () => {
    expect(check(ShipmentCreateRequestDto, valid).errors).toEqual([]);
  });

  it('rejects an unknown top-level property', () => {
    const { errors } = check(ShipmentCreateRequestDto, { ...valid, trackingNumber: 'ORB-X' });
    expect(propertiesInError(errors)).toContain('trackingNumber');
  });

  it.each([
    ['serviceLevel', { serviceLevel: 'TELEPORT' }],
    ['missing pickupAddress', { pickupAddress: undefined }],
    ['missing deliveryAddress', { deliveryAddress: undefined }],
    ['missing package', { package: undefined }],
  ])('rejects an invalid %s', (_label, patch) => {
    const payload = { ...valid, ...patch } as Record<string, unknown>;
    expect(check(ShipmentCreateRequestDto, payload).errors.length).toBeGreaterThan(0);
  });

  it('trims string fields through the declared transform', () => {
    const { instance } = check(ShipmentCreateRequestDto, {
      ...valid,
      pickupAddress: { ...address, city: '  Austin  ' },
    });
    expect(instance.pickupAddress?.city).toBe('Austin');
  });
});

describe('StatusTransitionRequestDto', () => {
  it('accepts a status with a version', () => {
    expect(check(StatusTransitionRequestDto, { status: 'CONFIRMED', version: 1 }).errors).toEqual(
      [],
    );
  });

  it('uppercases and trims the reason code', () => {
    const { instance } = check(StatusTransitionRequestDto, {
      status: 'CANCELLED',
      version: 2,
      reasonCode: '  customer_request  ',
    });
    expect(instance.reasonCode).toBe('CUSTOMER_REQUEST');
  });

  it.each([
    ['unknown status', { status: 'TELEPORTED', version: 1 }],
    ['version zero', { status: 'CONFIRMED', version: 0 }],
    ['version non-integer', { status: 'CONFIRMED', version: 1.5 }],
    ['empty note', { status: 'CONFIRMED', version: 1, note: '   ' }],
    ['unknown property', { status: 'CONFIRMED', version: 1, force: true }],
  ])('rejects %s', (_label, payload) => {
    expect(check(StatusTransitionRequestDto, payload).errors.length).toBeGreaterThan(0);
  });
});

describe('assignment DTOs', () => {
  it('accepts an assign body and rejects extras', () => {
    expect(check(AssignRequestDto, { courierId: UUID, version: 1 }).errors).toEqual([]);
    expect(
      check(AssignRequestDto, { courierId: UUID, version: 1, force: true }).errors.length,
    ).toBeGreaterThan(0);
  });

  it('requires a reason for a reassignment', () => {
    expect(
      check(ReassignRequestDto, { courierId: UUID, version: 1, reason: 'Courier unavailable' })
        .errors,
    ).toEqual([]);
    expect(
      check(ReassignRequestDto, { courierId: UUID, version: 1 }).errors.length,
    ).toBeGreaterThan(0);
    expect(
      check(ReassignRequestDto, { courierId: UUID, version: 1, reason: '  ' }).errors.length,
    ).toBeGreaterThan(0);
  });
});

describe('LocationUpdateRequestDto', () => {
  const valid = {
    latitude: 30.26,
    longitude: -97.74,
    accuracyMeters: 5,
    recordedAt: '2026-07-01T00:00:00.000Z',
  };

  it('accepts a valid coordinate', () => {
    expect(check(LocationUpdateRequestDto, valid).errors).toEqual([]);
  });

  it.each([
    ['latitude above range', { latitude: 90.1 }],
    ['latitude below range', { latitude: -90.1 }],
    ['longitude above range', { longitude: 180.1 }],
    ['longitude below range', { longitude: -180.1 }],
    ['negative accuracy', { accuracyMeters: -1 }],
    ['malformed recordedAt', { recordedAt: 'nope' }],
    ['unknown property', { speedKph: 10, headingDegrees: 10, extra: 1 }],
  ])('rejects %s', (_label, patch) => {
    const payload = { ...valid, ...patch } as Record<string, unknown>;
    expect(check(LocationUpdateRequestDto, payload).errors.length).toBeGreaterThan(0);
  });
});

describe('ManualEventRequestDto', () => {
  const valid = {
    type: 'NOTE',
    description: 'Something happened',
    visibility: 'PUBLIC',
    occurredAt: '2026-07-01T00:00:00.000Z',
  };

  it('accepts a NOTE and an EXCEPTION', () => {
    for (const type of ['NOTE', 'EXCEPTION']) {
      expect(check(ManualEventRequestDto, { ...valid, type }).errors).toEqual([]);
    }
  });

  it('requires the visibility field', () => {
    const { visibility: _omitted, ...withoutVisibility } = valid;
    expect(check(ManualEventRequestDto, withoutVisibility).errors.length).toBeGreaterThan(0);
  });

  it.each([
    ['unsupported type', { type: 'STATUS_CHANGE' }],
    ['empty description', { description: '  ' }],
    ['control character', { description: 'bad\u0000text' }],
    ['unknown visibility', { visibility: 'SECRET' }],
    ['unknown property', { extra: 1 }],
  ])('rejects %s', (_label, patch) => {
    expect(check(ManualEventRequestDto, { ...valid, ...patch }).errors.length).toBeGreaterThan(0);
  });
});

describe('QrResolveRequestDto and AiSummaryRequestDto', () => {
  it('accepts a payload within bounds and rejects outside', () => {
    expect(check(QrResolveRequestDto, { payload: 'https://a.test/ORB-A' }).errors).toEqual([]);
    expect(check(QrResolveRequestDto, { payload: '' }).errors.length).toBeGreaterThan(0);
    expect(check(QrResolveRequestDto, { payload: 'x'.repeat(2049) }).errors.length).toBeGreaterThan(
      0,
    );
    expect(check(QrResolveRequestDto, { payload: 'x', extra: 1 }).errors.length).toBeGreaterThan(0);
  });

  it('accepts an empty AI body and a bounded question', () => {
    expect(check(AiSummaryRequestDto, {}).errors).toEqual([]);
    expect(check(AiSummaryRequestDto, { question: 'Where is it?' }).errors).toEqual([]);
    expect(check(AiSummaryRequestDto, { question: '   ' }).errors.length).toBeGreaterThan(0);
    expect(check(AiSummaryRequestDto, { question: 'x'.repeat(501) }).errors.length).toBeGreaterThan(
      0,
    );
    expect(
      check(AiSummaryRequestDto, { question: 'bad\u0000question' }).errors.length,
    ).toBeGreaterThan(0);
    expect(check(AiSummaryRequestDto, { extra: 1 }).errors.length).toBeGreaterThan(0);
  });
});

describe('profile DTOs', () => {
  it('requires companyName on a customer update and allows null', () => {
    expect(check(CustomerUpdateDto, { companyName: 'Acme' }).errors).toEqual([]);
    expect(check(CustomerUpdateDto, { companyName: null }).errors).toEqual([]);
    expect(check(CustomerUpdateDto, {}).errors.length).toBeGreaterThan(0);
  });

  it('requires a real boolean for a user status body', () => {
    expect(check(UserStatusDto, { isActive: true }).errors).toEqual([]);
    expect(check(UserStatusDto, { isActive: false }).errors).toEqual([]);
    // A JSON body carries a real boolean; a string is not coerced here, unlike
    // a query-string flag.
    expect(check(UserStatusDto, { isActive: 'true' }).errors.length).toBeGreaterThan(0);
    expect(check(UserStatusDto, { isActive: 1 }).errors.length).toBeGreaterThan(0);
    expect(check(UserStatusDto, {}).errors.length).toBeGreaterThan(0);
    expect(check(UserStatusDto, { isActive: true, extra: 1 }).errors.length).toBeGreaterThan(0);
  });

  it('uppercases the employee code on a courier creation', () => {
    const { instance, errors } = check(CourierCreateRequestDto, {
      email: 'courier@example.com',
      password: 'Str0ng!pass',
      firstName: 'Qr',
      lastName: 'Courier',
      phone: '+15550000001',
      employeeCode: '  orb-c-aaa111 ',
      vehicleType: 'VAN',
    });
    expect(errors).toEqual([]);
    expect(instance.employeeCode).toBe('ORB-C-AAA111');
  });
});

describe('administration and analytics query DTOs', () => {
  it('accepts the declared admin user filters', () => {
    const { instance, errors } = check(AdminUserListQueryDto, {
      role: 'COURIER',
      isActive: 'true',
      createdFrom: '2026-01-01T00:00:00Z',
      createdTo: '2026-02-01T00:00:00Z',
      search: '  text  ',
      sortBy: 'email',
      sortOrder: 'asc',
      page: '1',
      limit: '10',
    });
    expect(errors).toEqual([]);
    expect(instance.isActive).toBe(true);
    expect(instance.search).toBe('text');
  });

  it.each([
    ['unknown role', { role: 'WIZARD' }],
    ['unknown sort field', { sortBy: 'nope' }],
    ['unknown property', { extra: 1 }],
  ])('rejects %s on the admin user query', (_label, payload) => {
    expect(check(AdminUserListQueryDto, payload).errors.length).toBeGreaterThan(0);
  });

  it('accepts the declared audit filters and rejects a bad actor id', () => {
    expect(
      check(AuditLogQueryDto, {
        actorUserId: UUID,
        action: 'auth.login',
        entityType: 'User',
        entityId: UUID,
        requestId: 'req-1',
      }).errors,
    ).toEqual([]);
    expect(check(AuditLogQueryDto, { actorUserId: 'nope' }).errors.length).toBeGreaterThan(0);
  });

  it('accepts analytics intervals, timezones, and buckets', () => {
    expect(
      check(AnalyticsQueryDto, {
        from: '2026-01-01T00:00:00Z',
        to: '2026-02-01T00:00:00Z',
        timezone: 'Asia/Bangkok',
      }).errors,
    ).toEqual([]);
    expect(check(ShipmentAnalyticsQueryDto, { bucket: 'week', timezone: 'UTC' }).errors).toEqual(
      [],
    );
    expect(check(ShipmentAnalyticsQueryDto, { bucket: 'hour' }).errors.length).toBeGreaterThan(0);
    expect(check(AnalyticsQueryDto, { unknown: 1 }).errors.length).toBeGreaterThan(0);
  });
});
