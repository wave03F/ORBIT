/**
 * Exact demo seed values (Requirements 2.3.11-2.3.17). These are the single
 * source of truth for both the seed and the convergence tests.
 */

export const DEMO_CUSTOMER_EMAIL = 'customer@orbit.local';
export const DEMO_COURIER_EMAIL = 'courier@orbit.local';
export const DEMO_TRACKING_NUMBER = 'ORB-DEMO00000001';
export const DEMO_EMPLOYEE_CODE = 'ORB-C-DEMO01';

export const DEMO_ADMIN = {
  firstName: 'ORBIT',
  lastName: 'Administrator',
  phone: '+10000000000',
};

export const DEMO_CUSTOMER = {
  email: DEMO_CUSTOMER_EMAIL,
  firstName: 'Demo',
  lastName: 'Customer',
  phone: '+10000000001',
  companyName: 'ORBIT Demo',
};

export const DEMO_COURIER = {
  email: DEMO_COURIER_EMAIL,
  firstName: 'Demo',
  lastName: 'Courier',
  phone: '+10000000002',
  employeeCode: DEMO_EMPLOYEE_CODE,
  vehicleType: 'VAN' as const,
  vehiclePlate: 'ORBIT-DEMO',
};

export const DEMO_SHIPMENT = {
  trackingNumber: DEMO_TRACKING_NUMBER,
  serviceLevel: 'EXPRESS' as const,
  status: 'IN_TRANSIT' as const,
  version: 5,
  description: 'Demo parcel',
  weightGrams: 1500,
  lengthMm: 300,
  widthMm: 200,
  heightMm: 150,
  declaredValueCents: 2500,
  currency: 'USD',
  specialInstructions: null as string | null,
  createdAt: new Date('2025-01-15T09:00:00Z'),
  confirmedAt: new Date('2025-01-15T09:05:00Z'),
  assignedAt: new Date('2025-01-15T09:10:00Z'),
  pickedUpAt: new Date('2025-01-15T09:20:00Z'),
  inTransitAt: new Date('2025-01-15T09:30:00Z'),
  updatedAt: new Date('2025-01-15T09:30:00Z'),
  estimatedDeliveryAt: new Date('2025-01-16T18:00:00Z'),
};

export interface AddressSpec {
  kind: 'PICKUP' | 'DELIVERY';
  contactName: string;
  contactPhone: string;
  line1: string;
  line2: string | null;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  countryCode: string;
  instructions: string | null;
}

export const DEMO_PICKUP_ADDRESS: AddressSpec = {
  kind: 'PICKUP',
  contactName: 'Demo Customer',
  contactPhone: '+10000000001',
  line1: '100 Orbit Way',
  line2: null,
  city: 'Austin',
  stateOrProvince: 'Texas',
  postalCode: '78701',
  countryCode: 'US',
  instructions: null,
};

export const DEMO_DELIVERY_ADDRESS: AddressSpec = {
  kind: 'DELIVERY',
  contactName: 'Demo Recipient',
  contactPhone: '+10000000003',
  line1: '200 Delivery Ave',
  line2: null,
  city: 'Dallas',
  stateOrProvince: 'Texas',
  postalCode: '75201',
  countryCode: 'US',
  instructions: null,
};

export interface DemoEventSpec {
  sequence: number;
  type: 'STATUS_CHANGED' | 'ASSIGNMENT';
  fromStatus: string | null;
  toStatus: string;
  description: string;
  occurredAt: Date;
  actor: 'customer' | 'courier' | 'admin';
}

export const DEMO_EVENTS: DemoEventSpec[] = [
  {
    sequence: 1,
    type: 'STATUS_CHANGED',
    fromStatus: null,
    toStatus: 'CREATED',
    description: 'Shipment created',
    occurredAt: new Date('2025-01-15T09:00:00Z'),
    actor: 'customer',
  },
  {
    sequence: 2,
    type: 'STATUS_CHANGED',
    fromStatus: 'CREATED',
    toStatus: 'CONFIRMED',
    description: 'Shipment confirmed',
    occurredAt: new Date('2025-01-15T09:05:00Z'),
    actor: 'customer',
  },
  {
    sequence: 3,
    type: 'ASSIGNMENT',
    fromStatus: 'CONFIRMED',
    toStatus: 'ASSIGNED',
    description: 'Courier assigned',
    occurredAt: new Date('2025-01-15T09:10:00Z'),
    actor: 'admin',
  },
  {
    sequence: 4,
    type: 'STATUS_CHANGED',
    fromStatus: 'ASSIGNED',
    toStatus: 'PICKED_UP',
    description: 'Shipment picked up',
    occurredAt: new Date('2025-01-15T09:20:00Z'),
    actor: 'courier',
  },
  {
    sequence: 5,
    type: 'STATUS_CHANGED',
    fromStatus: 'PICKED_UP',
    toStatus: 'IN_TRANSIT',
    description: 'Shipment in transit',
    occurredAt: new Date('2025-01-15T09:30:00Z'),
    actor: 'courier',
  },
];
