import { ShipmentScopeResolver } from './shipment-scope.resolver';
import type { PrismaService } from '../../persistence/prisma.service';

const SHIPMENT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

function harness() {
  const prisma = {
    customer: { findUnique: jest.fn().mockResolvedValue({ id: 'customer-1' }) },
    courier: { findUnique: jest.fn().mockResolvedValue({ id: 'courier-1' }) },
    shipment: {
      findUnique: jest.fn().mockResolvedValue({ id: SHIPMENT, customerId: 'customer-1' }),
    },
    assignment: { count: jest.fn().mockResolvedValue(0) },
  };
  return { resolver: new ShipmentScopeResolver(prisma as unknown as PrismaService), prisma };
}

describe('ShipmentScopeResolver.profileIds', () => {
  it('resolves the customer profile for a CUSTOMER', async () => {
    const h = harness();
    await expect(h.resolver.profileIds(USER, 'CUSTOMER')).resolves.toEqual({
      customerId: 'customer-1',
      courierId: null,
    });
    expect(h.prisma.courier.findUnique).not.toHaveBeenCalled();
  });

  it('resolves the courier profile for a COURIER', async () => {
    const h = harness();
    await expect(h.resolver.profileIds(USER, 'COURIER')).resolves.toEqual({
      customerId: null,
      courierId: 'courier-1',
    });
    expect(h.prisma.customer.findUnique).not.toHaveBeenCalled();
  });

  it('resolves no profile for an ADMIN', async () => {
    const h = harness();
    await expect(h.resolver.profileIds(USER, 'ADMIN')).resolves.toEqual({
      customerId: null,
      courierId: null,
    });
    expect(h.prisma.customer.findUnique).not.toHaveBeenCalled();
    expect(h.prisma.courier.findUnique).not.toHaveBeenCalled();
  });

  it('returns null when the profile row is absent', async () => {
    const h = harness();
    h.prisma.customer.findUnique.mockResolvedValue(null);
    await expect(h.resolver.profileIds(USER, 'CUSTOMER')).resolves.toEqual({
      customerId: null,
      courierId: null,
    });
  });
});

describe('ShipmentScopeResolver.factsFor', () => {
  it('reports a non-existent shipment without ownership or assignment', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(null);
    const facts = await h.resolver.factsFor(SHIPMENT, USER, 'ADMIN');
    expect(facts).toMatchObject({
      exists: false,
      shipmentId: SHIPMENT,
      customerId: null,
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    });
  });

  it('reports ownership when the customer profile matches', async () => {
    const h = harness();
    const facts = await h.resolver.factsFor(SHIPMENT, USER, 'CUSTOMER');
    expect(facts.exists).toBe(true);
    expect(facts.isOwner).toBe(true);
    expect(facts.ownCustomerId).toBe('customer-1');
  });

  it('reports no ownership for a different customer', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue({ id: SHIPMENT, customerId: 'other' });
    const facts = await h.resolver.factsFor(SHIPMENT, USER, 'CUSTOMER');
    expect(facts.isOwner).toBe(false);
  });

  it('reports an active assignment for a courier', async () => {
    const h = harness();
    h.prisma.assignment.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const facts = await h.resolver.factsFor(SHIPMENT, USER, 'COURIER');
    expect(facts.hasActiveAssignment).toBe(true);
    expect(facts.hasHistoricalAssignment).toBe(false);
  });

  it('reports a historical assignment for a courier', async () => {
    const h = harness();
    h.prisma.assignment.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2);
    const facts = await h.resolver.factsFor(SHIPMENT, USER, 'COURIER');
    expect(facts.hasActiveAssignment).toBe(false);
    expect(facts.hasHistoricalAssignment).toBe(true);
  });

  it('queries no assignment when the caller has no courier profile', async () => {
    const h = harness();
    h.prisma.courier.findUnique.mockResolvedValue(null);
    const facts = await h.resolver.factsFor(SHIPMENT, USER, 'COURIER');
    expect(h.prisma.assignment.count).not.toHaveBeenCalled();
    expect(facts.hasActiveAssignment).toBe(false);
  });
});

/** Build facts directly so the assertions cover every scope branch. */
function facts(overrides: Record<string, unknown> = {}) {
  return {
    exists: true,
    shipmentId: SHIPMENT,
    customerId: 'customer-1',
    ownCustomerId: 'customer-1',
    ownCourierId: 'courier-1',
    isOwner: true,
    hasActiveAssignment: false,
    hasHistoricalAssignment: false,
    ...overrides,
  } as Parameters<ShipmentScopeResolver['assertReadable']>[0];
}

describe('ShipmentScopeResolver.assertReadable', () => {
  const resolver = new ShipmentScopeResolver({} as unknown as PrismaService);

  it('grants full disclosure to an ADMIN and to the owner', () => {
    expect(resolver.assertReadable(facts(), 'ADMIN')).toBe('FULL');
    expect(resolver.assertReadable(facts(), 'CUSTOMER')).toBe('FULL');
  });

  it('grants full disclosure to the courier on the active assignment', () => {
    expect(
      resolver.assertReadable(facts({ isOwner: false, hasActiveAssignment: true }), 'COURIER'),
    ).toBe('FULL');
  });

  it('reduces disclosure to locality for a courier whose assignment ended', () => {
    expect(
      resolver.assertReadable(
        facts({ isOwner: false, hasActiveAssignment: false, hasHistoricalAssignment: true }),
        'COURIER',
      ),
    ).toBe('LOCALITY');
  });

  it('404s a non-existent shipment for every role', () => {
    for (const role of ['CUSTOMER', 'COURIER', 'ADMIN'] as const) {
      expect(() => resolver.assertReadable(facts({ exists: false }), role)).toThrow();
    }
  });

  it('404s a non-owner customer and an unassigned courier', () => {
    expect(() => resolver.assertReadable(facts({ isOwner: false }), 'CUSTOMER')).toThrow();
    expect(() => resolver.assertReadable(facts({ isOwner: false }), 'COURIER')).toThrow();
  });
});

describe('ShipmentScopeResolver.assertMutable', () => {
  const resolver = new ShipmentScopeResolver({} as unknown as PrismaService);

  it('permits an ADMIN, the owner, and the active courier', () => {
    expect(() => resolver.assertMutable(facts(), 'ADMIN')).not.toThrow();
    expect(() => resolver.assertMutable(facts(), 'CUSTOMER')).not.toThrow();
    expect(() =>
      resolver.assertMutable(facts({ isOwner: false, hasActiveAssignment: true }), 'COURIER'),
    ).not.toThrow();
  });

  it('denies a non-owner customer, a historical courier, and an absent shipment', () => {
    expect(() => resolver.assertMutable(facts({ isOwner: false }), 'CUSTOMER')).toThrow();
    expect(() =>
      resolver.assertMutable(facts({ isOwner: false, hasHistoricalAssignment: true }), 'COURIER'),
    ).toThrow();
    expect(() => resolver.assertMutable(facts({ exists: false }), 'ADMIN')).toThrow();
  });
});

describe('ShipmentScopeResolver.canSeeInternalEvents', () => {
  const resolver = new ShipmentScopeResolver({} as unknown as PrismaService);

  it('is true for an ADMIN and for any assigned courier', () => {
    expect(resolver.canSeeInternalEvents(facts(), 'ADMIN')).toBe(true);
    expect(resolver.canSeeInternalEvents(facts({ hasActiveAssignment: true }), 'COURIER')).toBe(
      true,
    );
    expect(resolver.canSeeInternalEvents(facts({ hasHistoricalAssignment: true }), 'COURIER')).toBe(
      true,
    );
  });

  it('is false for the owner and for an unassigned courier', () => {
    expect(resolver.canSeeInternalEvents(facts(), 'CUSTOMER')).toBe(false);
    expect(resolver.canSeeInternalEvents(facts(), 'COURIER')).toBe(false);
  });
});
