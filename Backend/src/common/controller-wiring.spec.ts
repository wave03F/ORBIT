import type { Request } from 'express';
import { ShipmentsController } from '../shipments/shipments.controller';
import { NotificationsController } from '../notifications/notifications.controller';
import { CustomersController } from '../customers/customers.controller';
import { CouriersController } from '../couriers/couriers.controller';
import { EventsController } from '../events/events.controller';
import { LocationsController } from '../locations/locations.controller';
import { AiController } from '../ai/ai.controller';
import type { AuthPrincipal, RequestContext } from './contracts/request-context';

/**
 * Controller wiring tests. Each handler is a thin delegation, so these tests
 * pin the exact service method and argument order used by every route. A
 * reordered or dropped argument is a real defect that end-to-end tests can
 * mask when two parameters share a type.
 */

const SHIPMENT = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = '33333333-3333-4333-8333-333333333333';
const COURIER = '44444444-4444-4444-8444-444444444444';
const NOTIFICATION = '55555555-5555-4555-8555-555555555555';
const USER = '22222222-2222-4222-8222-222222222222';

const principal = { userId: USER, role: 'ADMIN', tokenVersion: 0 } as AuthPrincipal;

const context: RequestContext = {
  requestId: 'req-1',
  receivedAt: new Date('2026-07-01T00:00:00.000Z'),
  sourceIp: '203.0.113.1',
  userAgent: 'jest',
  method: 'POST',
  path: '/api/v1/test',
  principal: null,
};

const req = { orbitContext: context } as unknown as Request;
const reqWithoutContext = {} as unknown as Request;

function serviceSpy<T extends string>(...methods: T[]): Record<T, jest.Mock> {
  return Object.fromEntries(
    methods.map((method) => [method, jest.fn().mockResolvedValue({ ok: method })]),
  ) as Record<T, jest.Mock>;
}

describe('ShipmentsController', () => {
  const shipments = serviceSpy('create', 'list', 'getById', 'update', 'timeline');
  const lifecycle = serviceSpy('transition');
  const controller = new ShipmentsController(shipments as never, lifecycle as never);

  it('delegates create with the body, context, and caller identity', async () => {
    const body = { serviceLevel: 'EXPRESS' } as never;
    await controller.create(body, principal, req);
    expect(shipments.create).toHaveBeenCalledWith(body, context, USER);
  });

  it('delegates list with the query, identity, and role', async () => {
    const query = { page: 1 } as never;
    await controller.list(query, principal);
    expect(shipments.list).toHaveBeenCalledWith(query, USER, 'ADMIN');
  });

  it('delegates getById and tracking with the shipment id, identity, and role', async () => {
    await controller.getById({ shipmentId: SHIPMENT } as never, principal);
    expect(shipments.getById).toHaveBeenCalledWith(SHIPMENT, USER, 'ADMIN');

    await controller.tracking({ shipmentId: SHIPMENT } as never, principal);
    expect(shipments.timeline).toHaveBeenCalledWith(SHIPMENT, USER, 'ADMIN');
  });

  it('delegates update with the id, body, and context before the identity', async () => {
    const body = { version: 1 } as never;
    await controller.update({ shipmentId: SHIPMENT } as never, body, principal, req);
    const args = shipments.update.mock.calls[0] as unknown[];
    expect(args[0]).toBe(SHIPMENT);
    expect(args[1]).toBe(body);
    expect(args[2]).toBe(context);
  });

  it('delegates a transition to the lifecycle service', async () => {
    const body = { status: 'CONFIRMED', version: 1 } as never;
    await controller.transition({ shipmentId: SHIPMENT } as never, body, principal, req);
    const args = lifecycle.transition.mock.calls[0] as unknown[];
    expect(args[0]).toBe(SHIPMENT);
    expect(args[1]).toBe(body);
    expect(args[2]).toBe(context);
  });

  it('fails loudly when the request context is missing', async () => {
    await expect(controller.create({} as never, principal, reqWithoutContext)).rejects.toThrow();
  });
});

describe('NotificationsController', () => {
  const notifications = serviceSpy('list', 'unreadCount', 'markAllRead', 'markRead');
  const controller = new NotificationsController(notifications as never);

  it('scopes every read and mutation to the caller identity', async () => {
    const query = { page: 1 } as never;
    await controller.list(principal, query);
    expect(notifications.list).toHaveBeenCalledWith(USER, query);

    await controller.unreadCount(principal);
    expect(notifications.unreadCount).toHaveBeenCalledWith(USER);

    await controller.markAllRead(principal);
    expect(notifications.markAllRead).toHaveBeenCalledWith(USER);

    await controller.markRead(principal, { notificationId: NOTIFICATION } as never);
    expect(notifications.markRead).toHaveBeenCalledWith(USER, NOTIFICATION);
  });
});

describe('CustomersController', () => {
  const customers = serviceSpy(
    'getMine',
    'updateMine',
    'createByAdmin',
    'list',
    'getById',
    'updateById',
  );
  const controller = new CustomersController(customers as never);

  it('delegates the own-profile routes with the caller identity', async () => {
    await controller.getMine(principal);
    expect(customers.getMine).toHaveBeenCalledWith(USER);

    const body = { companyName: 'Acme' } as never;
    await controller.updateMine(principal, body, req);
    expect(customers.updateMine).toHaveBeenCalledWith(USER, body, context);
  });

  it('delegates the administrative routes with the target identifier', async () => {
    const body = { companyName: 'Acme' } as never;
    await controller.create(body, principal, req);
    expect(customers.createByAdmin).toHaveBeenCalledWith(body, context, USER);

    const query = { page: 1 } as never;
    await controller.list(query);
    expect(customers.list).toHaveBeenCalledWith(query);

    await controller.getById({ customerId: CUSTOMER } as never);
    expect(customers.getById).toHaveBeenCalledWith(CUSTOMER);

    await controller.updateById({ customerId: CUSTOMER } as never, body, principal, req);
    expect(customers.updateById).toHaveBeenCalledWith(CUSTOMER, body, context, USER);
  });
});

describe('CouriersController', () => {
  const couriers = serviceSpy(
    'getMine',
    'setAvailability',
    'createByAdmin',
    'list',
    'getById',
    'updateById',
  );
  const controller = new CouriersController(couriers as never);

  it('delegates the own-profile routes with the caller identity', async () => {
    await controller.getMine(principal);
    expect(couriers.getMine).toHaveBeenCalledWith(USER);

    const body = { isAvailable: true } as never;
    await controller.setAvailability(principal, body, req);
    expect(couriers.setAvailability).toHaveBeenCalledWith(USER, body, context);
  });

  it('delegates the administrative routes with the target identifier', async () => {
    const body = { vehicleType: 'VAN' } as never;
    await controller.create(body, principal, req);
    expect(couriers.createByAdmin).toHaveBeenCalledWith(body, context, USER);

    const query = { page: 1 } as never;
    await controller.list(query);
    expect(couriers.list).toHaveBeenCalledWith(query);

    await controller.getById({ courierId: COURIER } as never);
    expect(couriers.getById).toHaveBeenCalledWith(COURIER);

    await controller.updateById({ courierId: COURIER } as never, body, principal, req);
    expect(couriers.updateById).toHaveBeenCalledWith(COURIER, body, context, USER);
  });
});

describe('EventsController', () => {
  const events = serviceSpy('appendManual', 'list');
  const controller = new EventsController(events as never);

  it('delegates an append with the shipment id, body, and context', async () => {
    const body = { type: 'NOTE' } as never;
    await controller.append({ shipmentId: SHIPMENT } as never, body, principal, req);
    const args = events.appendManual.mock.calls[0] as unknown[];
    expect(args[0]).toBe(SHIPMENT);
    expect(args[1]).toBe(body);
    expect(args[2]).toBe(context);
  });

  it('delegates a list with the shipment id, query, identity, and role', async () => {
    const query = { page: 1 } as never;
    await controller.list({ shipmentId: SHIPMENT } as never, query, principal);
    expect(events.list).toHaveBeenCalledWith(SHIPMENT, query, USER, 'ADMIN');
  });
});

describe('LocationsController', () => {
  const locations = serviceSpy('record', 'latest');
  const controller = new LocationsController(locations as never);

  it('delegates a record with the shipment id, body, and context', async () => {
    const body = { latitude: 1, longitude: 2 } as never;
    await controller.record({ shipmentId: SHIPMENT } as never, body, principal, req);
    const args = locations.record.mock.calls[0] as unknown[];
    expect(args[0]).toBe(SHIPMENT);
    expect(args[1]).toBe(body);
    expect(args[2]).toBe(context);
  });

  it('delegates the latest read with the shipment id, identity, and role', async () => {
    await controller.latest({ shipmentId: SHIPMENT } as never, principal);
    expect(locations.latest).toHaveBeenCalledWith(SHIPMENT, USER, 'ADMIN');
  });
});

describe('AiController', () => {
  const ai = serviceSpy('summarize');
  const controller = new AiController(ai as never);

  it('delegates a summary with the question, identity, role, and context', async () => {
    await controller.summary(
      { shipmentId: SHIPMENT } as never,
      { question: 'Where is it?' } as never,
      principal,
      req,
    );
    expect(ai.summarize).toHaveBeenCalledWith(SHIPMENT, 'Where is it?', USER, 'ADMIN', context);
  });

  it('passes an undefined question when the body omits it', async () => {
    await controller.summary({ shipmentId: SHIPMENT } as never, {} as never, principal, req);
    expect(ai.summarize).toHaveBeenLastCalledWith(SHIPMENT, undefined, USER, 'ADMIN', context);
  });

  it('fails loudly when the request context is missing', async () => {
    await expect(
      controller.summary(
        { shipmentId: SHIPMENT } as never,
        {} as never,
        principal,
        reqWithoutContext,
      ),
    ).rejects.toThrow();
  });
});
