import {
  decideTransition,
  describeTransition,
  LIFECYCLE_MATRIX,
  LIFECYCLE_TIMESTAMP_FIELD,
  reasonDomainFor,
  ShipmentStatusValue,
  TERMINAL_STATUSES,
} from './lifecycle.policy';
import type { Role } from '../../common/contracts/request-context';

interface Options {
  actor?: Role;
  isOwner?: boolean;
  isActiveCourier?: boolean;
  operation?: 'STATUS' | 'ASSIGNMENT';
  reasonCode?: string | null;
  note?: string | null;
  deliveredTo?: string | null;
}

function decide(source: ShipmentStatusValue, target: ShipmentStatusValue, options: Options = {}) {
  return decideTransition({
    source,
    target,
    actor: options.actor ?? 'ADMIN',
    isOwner: options.isOwner ?? false,
    isActiveCourier: options.isActiveCourier ?? false,
    operation: options.operation ?? 'STATUS',
    reasonCode: options.reasonCode ?? null,
    note: options.note ?? null,
    deliveredTo: options.deliveredTo ?? null,
  });
}

describe('lifecycle matrix acceptance', () => {
  it('accepts every status-route matrix entry for an ADMIN', () => {
    for (const entry of LIFECYCLE_MATRIX.filter((e) => e.operation === 'STATUS')) {
      const extras: Options = { actor: 'ADMIN' };
      if (entry.to === 'CANCELLED') extras.reasonCode = 'OPERATIONAL';
      if (entry.to === 'DELIVERY_FAILED') extras.reasonCode = 'DAMAGED';
      if (entry.to === 'RETURNED') extras.reasonCode = 'DAMAGED';
      if (entry.to === 'DELIVERED') extras.deliveredTo = 'Recipient';
      expect(decide(entry.from, entry.to, extras).accepted).toBe(true);
    }
  });

  it('rejects ASSIGNED as a status-route target', () => {
    const result = decide('CONFIRMED', 'ASSIGNED', { actor: 'ADMIN' });
    expect(result).toMatchObject({ accepted: false, code: 'INVALID_TRANSITION' });
  });

  it('accepts the assignment operation for CONFIRMED to ASSIGNED', () => {
    expect(
      decide('CONFIRMED', 'ASSIGNED', { actor: 'ADMIN', operation: 'ASSIGNMENT' }).accepted,
    ).toBe(true);
  });

  it('rejects a same-state target', () => {
    expect(decide('CREATED', 'CREATED')).toMatchObject({ code: 'INVALID_TRANSITION' });
  });

  it('rejects any outbound transition from a terminal status', () => {
    for (const terminal of TERMINAL_STATUSES) {
      expect(decide(terminal, 'CONFIRMED')).toMatchObject({ code: 'INVALID_TRANSITION' });
    }
  });

  it('rejects an unlisted pair', () => {
    expect(decide('CREATED', 'DELIVERED', { deliveredTo: 'X' })).toMatchObject({
      code: 'INVALID_TRANSITION',
    });
  });
});

describe('lifecycle actor rules', () => {
  it('allows the owner but not a non-owner customer to confirm', () => {
    expect(decide('CREATED', 'CONFIRMED', { actor: 'CUSTOMER', isOwner: true }).accepted).toBe(
      true,
    );
    expect(decide('CREATED', 'CONFIRMED', { actor: 'CUSTOMER', isOwner: false })).toMatchObject({
      code: 'INVALID_TRANSITION',
    });
  });

  it('allows the active courier but not an unassigned courier to pick up', () => {
    expect(
      decide('ASSIGNED', 'PICKED_UP', { actor: 'COURIER', isActiveCourier: true }).accepted,
    ).toBe(true);
    expect(
      decide('ASSIGNED', 'PICKED_UP', { actor: 'COURIER', isActiveCourier: false }),
    ).toMatchObject({ code: 'INVALID_TRANSITION' });
  });

  it('restricts ADMIN-only transitions', () => {
    expect(
      decide('ASSIGNED', 'CANCELLED', {
        actor: 'CUSTOMER',
        isOwner: true,
        reasonCode: 'CUSTOMER_REQUEST',
      }),
    ).toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(
      decide('DELIVERY_FAILED', 'OUT_FOR_DELIVERY', { actor: 'COURIER', isActiveCourier: true }),
    ).toMatchObject({ code: 'INVALID_TRANSITION' });
  });
});

describe('lifecycle conditional fields', () => {
  it('requires a reason for each reason target', () => {
    expect(decide('CREATED', 'CANCELLED')).toMatchObject({
      code: 'VALIDATION_ERROR',
      field: 'reasonCode',
    });
    expect(decide('OUT_FOR_DELIVERY', 'DELIVERY_FAILED', { actor: 'ADMIN' })).toMatchObject({
      field: 'reasonCode',
    });
    expect(decide('DELIVERY_FAILED', 'RETURNED')).toMatchObject({ field: 'reasonCode' });
  });

  it('rejects a reason outside the target enumeration', () => {
    expect(decide('CREATED', 'CANCELLED', { reasonCode: 'DAMAGED' })).toMatchObject({
      code: 'VALIDATION_ERROR',
      field: 'reasonCode',
    });
  });

  it('requires a note when the reason is OTHER', () => {
    expect(decide('CREATED', 'CANCELLED', { reasonCode: 'OTHER' })).toMatchObject({
      field: 'note',
    });
    expect(decide('CREATED', 'CANCELLED', { reasonCode: 'OTHER', note: '   ' })).toMatchObject({
      field: 'note',
    });
    expect(
      decide('CREATED', 'CANCELLED', { reasonCode: 'OTHER', note: 'duplicate order' }).accepted,
    ).toBe(true);
  });

  it('rejects a reason supplied for a non-reason target', () => {
    expect(decide('CREATED', 'CONFIRMED', { reasonCode: 'OPERATIONAL' })).toMatchObject({
      field: 'reasonCode',
    });
  });

  it('requires deliveredTo only for DELIVERED', () => {
    expect(decide('OUT_FOR_DELIVERY', 'DELIVERED')).toMatchObject({ field: 'deliveredTo' });
    expect(decide('OUT_FOR_DELIVERY', 'DELIVERED', { deliveredTo: '  ' })).toMatchObject({
      field: 'deliveredTo',
    });
    expect(decide('CREATED', 'CONFIRMED', { deliveredTo: 'X' })).toMatchObject({
      field: 'deliveredTo',
    });
  });
});

describe('lifecycle helpers', () => {
  it('maps each reason target to its enumeration', () => {
    expect(reasonDomainFor('CANCELLED')).toContain('CUSTOMER_REQUEST');
    expect(reasonDomainFor('DELIVERY_FAILED')).toContain('RECIPIENT_UNAVAILABLE');
    expect(reasonDomainFor('RETURNED')).toContain('DELIVERY_ATTEMPTS_EXHAUSTED');
    expect(reasonDomainFor('CONFIRMED')).toBeNull();
  });

  it('maps every status to its lifecycle timestamp field', () => {
    expect(LIFECYCLE_TIMESTAMP_FIELD.CREATED).toBeNull();
    expect(LIFECYCLE_TIMESTAMP_FIELD.CONFIRMED).toBe('confirmedAt');
    expect(LIFECYCLE_TIMESTAMP_FIELD.DELIVERY_FAILED).toBe('deliveryFailedAt');
    expect(LIFECYCLE_TIMESTAMP_FIELD.RETURNED).toBe('returnedAt');
  });

  it('derives a description and appends a supplied note', () => {
    expect(describeTransition('CONFIRMED')).toBe('Shipment confirmed');
    expect(describeTransition('CANCELLED', 'customer asked')).toBe(
      'Shipment cancelled: customer asked',
    );
    expect(describeTransition('CANCELLED', '   ')).toBe('Shipment cancelled');
  });
});
