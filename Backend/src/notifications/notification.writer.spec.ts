import {
  deduplicationKey,
  selectAssignmentRecipients,
  selectManualEventRecipients,
  selectReassignmentRecipients,
  selectStatusTransitionRecipients,
} from './notification.writer';

const OWNER = 'owner-user';
const PREV = 'prev-courier-user';
const NEW = 'new-courier-user';
const ADMIN_A = 'admin-a';
const ADMIN_B = 'admin-b';

const base = {
  ownerUserId: OWNER,
  previousCourierUserId: null as string | null,
  newCourierUserId: null as string | null,
  initiatorUserId: OWNER,
  activeAdminUserIds: [] as readonly string[],
};

describe('selectStatusTransitionRecipients', () => {
  it('always notifies the owner with SHIPMENT_STATUS', () => {
    expect(selectStatusTransitionRecipients(base, 'CONFIRMED')).toEqual([
      { userId: OWNER, type: 'SHIPMENT_STATUS' },
    ]);
  });

  it('adds the previously active courier when it differs from the initiator', () => {
    const result = selectStatusTransitionRecipients(
      { ...base, previousCourierUserId: PREV, initiatorUserId: OWNER },
      'IN_TRANSIT',
    );
    expect(result).toEqual([
      { userId: OWNER, type: 'SHIPMENT_STATUS' },
      { userId: PREV, type: 'SHIPMENT_STATUS' },
    ]);
  });

  it('omits the courier when the courier initiated the change', () => {
    const result = selectStatusTransitionRecipients(
      { ...base, previousCourierUserId: PREV, initiatorUserId: PREV },
      'IN_TRANSIT',
    );
    expect(result).toEqual([{ userId: OWNER, type: 'SHIPMENT_STATUS' }]);
  });

  it('adds DELIVERY_EXCEPTION for the owner and every active admin on failure', () => {
    const result = selectStatusTransitionRecipients(
      {
        ...base,
        previousCourierUserId: PREV,
        initiatorUserId: PREV,
        activeAdminUserIds: [ADMIN_A, ADMIN_B],
      },
      'DELIVERY_FAILED',
    );
    expect(result).toEqual([
      { userId: OWNER, type: 'SHIPMENT_STATUS' },
      { userId: OWNER, type: 'DELIVERY_EXCEPTION' },
      { userId: ADMIN_A, type: 'DELIVERY_EXCEPTION' },
      { userId: ADMIN_B, type: 'DELIVERY_EXCEPTION' },
    ]);
  });

  it('never repeats a recipient and type pair', () => {
    const result = selectStatusTransitionRecipients(
      { ...base, activeAdminUserIds: [OWNER, OWNER] },
      'DELIVERY_FAILED',
    );
    const keys = result.map((r) => `${r.userId}|${r.type}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('selectAssignmentRecipients', () => {
  it('notifies the owner and the newly assigned courier', () => {
    expect(selectAssignmentRecipients({ ...base, newCourierUserId: NEW })).toEqual([
      { userId: OWNER, type: 'SHIPMENT_STATUS' },
      { userId: NEW, type: 'COURIER_ASSIGNMENT' },
    ]);
  });

  it('omits the courier entry when none is assigned', () => {
    expect(selectAssignmentRecipients(base)).toEqual([{ userId: OWNER, type: 'SHIPMENT_STATUS' }]);
  });
});

describe('selectReassignmentRecipients', () => {
  it('notifies the owner plus both couriers', () => {
    expect(
      selectReassignmentRecipients({
        ...base,
        previousCourierUserId: PREV,
        newCourierUserId: NEW,
      }),
    ).toEqual([
      { userId: OWNER, type: 'SHIPMENT_STATUS' },
      { userId: PREV, type: 'COURIER_ASSIGNMENT' },
      { userId: NEW, type: 'COURIER_ASSIGNMENT' },
    ]);
  });
});

describe('selectManualEventRecipients', () => {
  it('produces none for a NOTE event', () => {
    expect(selectManualEventRecipients({ ...base, activeAdminUserIds: [ADMIN_A] }, 'NOTE')).toEqual(
      [],
    );
  });

  it('notifies the owner and active admins for an EXCEPTION event', () => {
    expect(
      selectManualEventRecipients({ ...base, activeAdminUserIds: [ADMIN_A] }, 'EXCEPTION'),
    ).toEqual([
      { userId: OWNER, type: 'DELIVERY_EXCEPTION' },
      { userId: ADMIN_A, type: 'DELIVERY_EXCEPTION' },
    ]);
  });
});

describe('deduplicationKey', () => {
  it('builds the deterministic event-recipient-type key', () => {
    expect(deduplicationKey('event-1', 'user-1', 'SHIPMENT_STATUS')).toBe(
      'event:event-1:recipient:user-1:type:SHIPMENT_STATUS',
    );
  });
});
