import { Role } from '../../common/contracts/request-context';

/**
 * Response projections (glossary User_View / Customer_View / Courier_View).
 * These interfaces are the single source of the exact field set returned to
 * clients. Credential and token-storage fields (`passwordHash`,
 * `tokenVersion`, refresh-token rows) are structurally absent.
 */

export interface UserView {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly phone: string;
  readonly role: Role;
  readonly isActive: boolean;
  readonly lastLoginAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CustomerView {
  readonly id: string;
  readonly user: UserView;
  readonly companyName: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CourierView {
  readonly id: string;
  readonly user: UserView;
  readonly employeeCode: string;
  readonly vehicleType: string;
  readonly vehiclePlate: string | null;
  readonly isAvailable: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Minimal shape of a persisted user needed to build a User_View. */
export interface UserRecordLike {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toUserView(user: UserRecordLike): UserView {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export interface CustomerRecordLike {
  id: string;
  companyName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toCustomerView(customer: CustomerRecordLike, user: UserRecordLike): CustomerView {
  return {
    id: customer.id,
    user: toUserView(user),
    companyName: customer.companyName,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
  };
}

export interface CourierRecordLike {
  id: string;
  employeeCode: string;
  vehicleType: string;
  vehiclePlate: string | null;
  isAvailable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toCourierView(courier: CourierRecordLike, user: UserRecordLike): CourierView {
  return {
    id: courier.id,
    user: toUserView(user),
    employeeCode: courier.employeeCode,
    vehicleType: courier.vehicleType,
    vehiclePlate: courier.vehiclePlate,
    isAvailable: courier.isAvailable,
    createdAt: courier.createdAt.toISOString(),
    updatedAt: courier.updatedAt.toISOString(),
  };
}
