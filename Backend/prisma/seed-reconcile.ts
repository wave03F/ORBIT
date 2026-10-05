import type { Prisma } from '@prisma/client';
import { SeedConfig } from './seed-config';
import {
  AddressSpec,
  DEMO_ADMIN,
  DEMO_COURIER,
  DEMO_CUSTOMER,
  DEMO_DELIVERY_ADDRESS,
  DEMO_EVENTS,
  DEMO_PICKUP_ADDRESS,
  DEMO_SHIPMENT,
} from './seed-data';

type Tx = Prisma.TransactionClient;

export interface HashFn {
  (plaintext: string): Promise<string>;
}

/**
 * Idempotent reconciliation of all demo data (Requirements 2.3.11-2.3.20).
 * Natural keys (emails, employee code, tracking number, address pair, event
 * sequence) are reused when present. Existing password hashes are preserved.
 * Declared non-credential fields and relationships are reconciled to the
 * canonical demo values. No undeclared row is created.
 */
export async function reconcileSeed(tx: Tx, config: SeedConfig, hash: HashFn): Promise<void> {
  // --- Admin ---------------------------------------------------------------
  const adminHash = await hashFor(tx, config.adminEmail, config.adminPassword, hash);
  const admin = await upsertUser(tx, {
    email: config.adminEmail,
    passwordHash: adminHash,
    firstName: DEMO_ADMIN.firstName,
    lastName: DEMO_ADMIN.lastName,
    phone: DEMO_ADMIN.phone,
    role: 'ADMIN',
  });

  // --- Customer ------------------------------------------------------------
  const customerHash = await hashFor(tx, DEMO_CUSTOMER.email, config.adminPassword, hash);
  const customerUser = await upsertUser(tx, {
    email: DEMO_CUSTOMER.email,
    passwordHash: customerHash,
    firstName: DEMO_CUSTOMER.firstName,
    lastName: DEMO_CUSTOMER.lastName,
    phone: DEMO_CUSTOMER.phone,
    role: 'CUSTOMER',
  });
  const customer = await upsertCustomer(tx, customerUser.id, DEMO_CUSTOMER.companyName);

  // --- Courier -------------------------------------------------------------
  const courierHash = await hashFor(tx, DEMO_COURIER.email, config.adminPassword, hash);
  const courierUser = await upsertUser(tx, {
    email: DEMO_COURIER.email,
    passwordHash: courierHash,
    firstName: DEMO_COURIER.firstName,
    lastName: DEMO_COURIER.lastName,
    phone: DEMO_COURIER.phone,
    role: 'COURIER',
  });
  const courier = await upsertCourier(tx, courierUser.id);

  // --- Shipment ------------------------------------------------------------
  // currentCourierId is set only after the active assignment exists, so the
  // deferred current-courier invariant holds at commit. We first create the
  // shipment with null currentCourierId, create the active assignment, then
  // set currentCourierId to the courier.
  const shipment = await upsertShipment(tx, customer.id);

  // --- Addresses -----------------------------------------------------------
  await upsertAddress(tx, shipment.id, DEMO_PICKUP_ADDRESS);
  await upsertAddress(tx, shipment.id, DEMO_DELIVERY_ADDRESS);

  // --- Active assignment ---------------------------------------------------
  await upsertActiveAssignment(tx, shipment.id, courier.id, admin.id);

  // Set currentCourierId to the active courier and pin updated_at to the exact
  // demo value with a raw statement, bypassing Prisma's @updatedAt so repeated
  // seeds converge to an identical updated_at (Requirement 2.3.19).
  await tx.$executeRaw`
    UPDATE "shipments"
    SET "current_courier_id" = ${courier.id}::uuid,
        "updated_at" = ${DEMO_SHIPMENT.updatedAt}
    WHERE "id" = ${shipment.id}::uuid
  `;

  // --- Events --------------------------------------------------------------
  const actorIds = { customer: customerUser.id, courier: courierUser.id, admin: admin.id };
  for (const spec of DEMO_EVENTS) {
    await upsertEvent(tx, shipment.id, spec, actorIds);
  }
}

/** Reuse the existing hash when the user already exists; else hash the config password. */
async function hashFor(tx: Tx, email: string, password: string, hash: HashFn): Promise<string> {
  const existing = await tx.user.findUnique({ where: { email }, select: { passwordHash: true } });
  if (existing) {
    return existing.passwordHash;
  }
  return hash(password);
}

interface UserSpec {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  phone: string;
  role: 'ADMIN' | 'CUSTOMER' | 'COURIER';
}

async function upsertUser(tx: Tx, spec: UserSpec) {
  const existing = await tx.user.findUnique({ where: { email: spec.email } });

  // Converged already: return the row untouched. Prisma's `@updatedAt` moves
  // `updated_at` on every write, so updating an unchanged row would break seed
  // idempotence for timestamps (Requirement 2.3).
  if (
    existing &&
    existing.firstName === spec.firstName &&
    existing.lastName === spec.lastName &&
    existing.phone === spec.phone &&
    existing.role === spec.role &&
    existing.isActive &&
    existing.passwordHash === spec.passwordHash
  ) {
    return existing;
  }

  return tx.user.upsert({
    where: { email: spec.email },
    // On update, preserve the existing passwordHash (spec.passwordHash was
    // resolved from the existing row when present) and reconcile other fields.
    update: {
      firstName: spec.firstName,
      lastName: spec.lastName,
      phone: spec.phone,
      role: spec.role,
      isActive: true,
      passwordHash: spec.passwordHash,
    },
    create: {
      email: spec.email,
      passwordHash: spec.passwordHash,
      firstName: spec.firstName,
      lastName: spec.lastName,
      phone: spec.phone,
      role: spec.role,
      isActive: true,
      tokenVersion: 0,
    },
  });
}

async function upsertCustomer(tx: Tx, userId: string, companyName: string) {
  // Skip the write when the row already matches, so `@updatedAt` does not move
  // on a converged seed (Requirement 2.3).
  const existingCustomer = await tx.customer.findUnique({ where: { userId } });
  if (existingCustomer && existingCustomer.companyName === companyName) {
    return existingCustomer;
  }
  return tx.customer.upsert({
    where: { userId },
    update: { companyName },
    create: { userId, companyName },
  });
}

async function upsertCourier(tx: Tx, userId: string) {
  const existing = await tx.courier.findUnique({ where: { userId } });
  if (
    existing &&
    existing.employeeCode === DEMO_COURIER.employeeCode &&
    existing.vehicleType === DEMO_COURIER.vehicleType &&
    existing.vehiclePlate === DEMO_COURIER.vehiclePlate &&
    existing.isAvailable
  ) {
    return existing;
  }
  return tx.courier.upsert({
    where: { userId },
    update: {
      employeeCode: DEMO_COURIER.employeeCode,
      vehicleType: DEMO_COURIER.vehicleType,
      vehiclePlate: DEMO_COURIER.vehiclePlate,
      isAvailable: true,
    },
    create: {
      userId,
      employeeCode: DEMO_COURIER.employeeCode,
      vehicleType: DEMO_COURIER.vehicleType,
      vehiclePlate: DEMO_COURIER.vehiclePlate,
      isAvailable: true,
    },
  });
}

async function upsertShipment(tx: Tx, customerId: string) {
  const s = DEMO_SHIPMENT;
  return tx.shipment.upsert({
    where: { trackingNumber: s.trackingNumber },
    update: {
      customerId,
      status: s.status,
      serviceLevel: s.serviceLevel,
      description: s.description,
      weightGrams: s.weightGrams,
      lengthMm: s.lengthMm,
      widthMm: s.widthMm,
      heightMm: s.heightMm,
      declaredValueCents: s.declaredValueCents,
      currency: s.currency,
      specialInstructions: s.specialInstructions,
      version: s.version,
      estimatedDeliveryAt: s.estimatedDeliveryAt,
      confirmedAt: s.confirmedAt,
      assignedAt: s.assignedAt,
      pickedUpAt: s.pickedUpAt,
      inTransitAt: s.inTransitAt,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    },
    create: {
      trackingNumber: s.trackingNumber,
      customerId,
      status: s.status,
      serviceLevel: s.serviceLevel,
      description: s.description,
      weightGrams: s.weightGrams,
      lengthMm: s.lengthMm,
      widthMm: s.widthMm,
      heightMm: s.heightMm,
      declaredValueCents: s.declaredValueCents,
      currency: s.currency,
      specialInstructions: s.specialInstructions,
      version: s.version,
      estimatedDeliveryAt: s.estimatedDeliveryAt,
      confirmedAt: s.confirmedAt,
      assignedAt: s.assignedAt,
      pickedUpAt: s.pickedUpAt,
      inTransitAt: s.inTransitAt,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    },
  });
}

async function upsertAddress(tx: Tx, shipmentId: string, spec: AddressSpec) {
  // Skip the write when the row already matches, so `@updatedAt` does not move
  // on a converged seed (Requirement 2.3).
  const existing = await tx.address.findUnique({
    where: { shipmentId_kind: { shipmentId, kind: spec.kind } },
  });
  if (
    existing &&
    existing.contactName === spec.contactName &&
    existing.contactPhone === spec.contactPhone &&
    existing.line1 === spec.line1 &&
    existing.line2 === spec.line2 &&
    existing.city === spec.city &&
    existing.stateOrProvince === spec.stateOrProvince &&
    existing.postalCode === spec.postalCode &&
    existing.countryCode === spec.countryCode &&
    existing.instructions === spec.instructions
  ) {
    return;
  }

  await tx.address.upsert({
    where: { shipmentId_kind: { shipmentId, kind: spec.kind } },
    update: {
      contactName: spec.contactName,
      contactPhone: spec.contactPhone,
      line1: spec.line1,
      line2: spec.line2,
      city: spec.city,
      stateOrProvince: spec.stateOrProvince,
      postalCode: spec.postalCode,
      countryCode: spec.countryCode,
      instructions: spec.instructions,
    },
    create: {
      shipmentId,
      kind: spec.kind,
      contactName: spec.contactName,
      contactPhone: spec.contactPhone,
      line1: spec.line1,
      line2: spec.line2,
      city: spec.city,
      stateOrProvince: spec.stateOrProvince,
      postalCode: spec.postalCode,
      countryCode: spec.countryCode,
      instructions: spec.instructions,
    },
  });
}

async function upsertActiveAssignment(
  tx: Tx,
  shipmentId: string,
  courierId: string,
  adminId: string,
) {
  const existing = await tx.assignment.findFirst({
    where: { shipmentId, endedAt: null },
  });
  if (existing) {
    await tx.assignment.update({
      where: { id: existing.id },
      data: {
        courierId,
        assignedByUserId: adminId,
        assignedAt: DEMO_SHIPMENT.assignedAt,
        endedAt: null,
        endedByUserId: null,
        endReason: null,
      },
    });
    return existing;
  }
  return tx.assignment.create({
    data: {
      shipmentId,
      courierId,
      assignedByUserId: adminId,
      assignedAt: DEMO_SHIPMENT.assignedAt,
    },
  });
}

async function upsertEvent(
  tx: Tx,
  shipmentId: string,
  spec: (typeof DEMO_EVENTS)[number],
  actorIds: { customer: string; courier: string; admin: string },
) {
  const actorUserId = actorIds[spec.actor];
  await tx.deliveryEvent.upsert({
    where: { shipmentId_sequence: { shipmentId, sequence: spec.sequence } },
    update: {
      type: spec.type,
      fromStatus: spec.fromStatus as never,
      toStatus: spec.toStatus as never,
      description: spec.description,
      reasonCode: null,
      locationText: null,
      visibility: 'PUBLIC',
      actorUserId,
      occurredAt: spec.occurredAt,
      createdAt: spec.occurredAt,
    },
    create: {
      shipmentId,
      sequence: spec.sequence,
      type: spec.type,
      fromStatus: spec.fromStatus as never,
      toStatus: spec.toStatus as never,
      description: spec.description,
      reasonCode: null,
      locationText: null,
      visibility: 'PUBLIC',
      actorUserId,
      occurredAt: spec.occurredAt,
      createdAt: spec.occurredAt,
    },
  });
}
