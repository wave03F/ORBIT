import {
  ShipmentRecordLike,
  toAssignedCourierView,
  toShipmentDetailView,
  toShipmentSummaryView,
  toTrackingTimelineView,
} from './shipment-views';

const now = new Date('2026-04-01T10:00:00.000Z');

function address(kind: 'PICKUP' | 'DELIVERY') {
  return {
    kind,
    contactName: `${kind} Contact`,
    contactPhone: '+15550000001',
    line1: `${kind} line 1`,
    line2: null,
    city: 'Austin',
    stateOrProvince: 'Texas',
    postalCode: '78701',
    countryCode: 'US',
    instructions: null,
  };
}

function shipment(overrides: Partial<ShipmentRecordLike> = {}): ShipmentRecordLike {
  return {
    id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
    trackingNumber: 'ORB-ABCDEF123456',
    status: 'CREATED',
    serviceLevel: 'EXPRESS',
    description: 'Demo parcel',
    weightGrams: 1500,
    lengthMm: 300,
    widthMm: 200,
    heightMm: 150,
    declaredValueCents: 2500,
    currency: 'USD',
    specialInstructions: null,
    estimatedDeliveryAt: null,
    confirmedAt: null,
    assignedAt: null,
    pickedUpAt: null,
    inTransitAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    cancelledAt: null,
    deliveryFailedAt: null,
    returnedAt: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    addresses: [address('PICKUP'), address('DELIVERY')],
    currentCourier: null,
    ...overrides,
  };
}

const courier = {
  id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb',
  employeeCode: 'ORB-C-ABC123',
  vehicleType: 'VAN',
  vehiclePlate: 'ORBIT-1',
  user: { firstName: 'Demo', lastName: 'Courier' },
};

describe('toAssignedCourierView', () => {
  it('exposes exactly the assigned-courier keys and omits contact data', () => {
    const view = toAssignedCourierView(courier);
    expect(Object.keys(view ?? {}).sort()).toEqual(
      ['employeeCode', 'firstName', 'id', 'lastName', 'vehiclePlate', 'vehicleType'].sort(),
    );
  });

  it('returns null when there is no current courier', () => {
    expect(toAssignedCourierView(null)).toBeNull();
    expect(toAssignedCourierView(undefined)).toBeNull();
  });
});

describe('toShipmentSummaryView', () => {
  it('exposes exactly the summary keys with locality-only addresses', () => {
    const view = toShipmentSummaryView(shipment({ currentCourier: courier }));
    expect(Object.keys(view).sort()).toEqual(
      [
        'createdAt',
        'currentCourier',
        'delivery',
        'estimatedDeliveryAt',
        'id',
        'package',
        'pickup',
        'serviceLevel',
        'status',
        'trackingNumber',
        'updatedAt',
        'version',
      ].sort(),
    );
    expect(Object.keys(view.pickup).sort()).toEqual(
      ['city', 'countryCode', 'stateOrProvince'].sort(),
    );
    expect(Object.keys(view.package)).toEqual(['description']);
  });
});

describe('toShipmentDetailView', () => {
  it('includes complete address objects for FULL disclosure', () => {
    const view = toShipmentDetailView(shipment(), 'FULL');
    expect(Object.keys(view.pickupAddress).sort()).toEqual(
      [
        'city',
        'contactName',
        'contactPhone',
        'countryCode',
        'instructions',
        'line1',
        'line2',
        'postalCode',
        'stateOrProvince',
      ].sort(),
    );
  });

  it('redacts to locality plus postal code for LOCALITY disclosure', () => {
    const view = toShipmentDetailView(shipment(), 'LOCALITY');
    expect(Object.keys(view.pickupAddress).sort()).toEqual(
      ['city', 'countryCode', 'postalCode', 'stateOrProvince'].sort(),
    );
    expect(JSON.stringify(view)).not.toContain('contactPhone');
  });

  it('serializes lifecycle timestamps as RFC 3339 or null', () => {
    const view = toShipmentDetailView(shipment({ confirmedAt: now, deliveredAt: null }), 'FULL');
    expect(view.confirmedAt).toBe('2026-04-01T10:00:00.000Z');
    expect(view.deliveredAt).toBeNull();
  });

  it('throws when a required address is missing', () => {
    expect(() => toShipmentDetailView(shipment({ addresses: [address('PICKUP')] }))).toThrow();
  });
});

describe('toTrackingTimelineView', () => {
  it('maps the summary plus ordered events with exact event keys', () => {
    const view = toTrackingTimelineView(shipment(), [
      {
        sequence: 1,
        type: 'STATUS_CHANGED',
        fromStatus: null,
        toStatus: 'CREATED',
        description: 'Shipment created',
        reasonCode: null,
        locationText: null,
        visibility: 'PUBLIC',
        occurredAt: now,
      },
    ]);
    expect(view.shipment.trackingNumber).toBe('ORB-ABCDEF123456');
    expect(Object.keys(view.events[0] ?? {}).sort()).toEqual(
      [
        'description',
        'fromStatus',
        'locationText',
        'occurredAt',
        'reasonCode',
        'sequence',
        'toStatus',
        'type',
        'visibility',
      ].sort(),
    );
  });
});
