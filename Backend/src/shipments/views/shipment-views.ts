/**
 * Shipment response projections. These mappers are the single source of the
 * exact field sets returned to clients: database foreign keys replaced by
 * nested views, no credential/token/audit data, and no exact courier location
 * (Requirement 5.2.18).
 */

export interface AssignedCourierView {
  readonly id: string;
  readonly employeeCode: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly vehicleType: string;
  readonly vehiclePlate: string | null;
}

export interface LocalityView {
  readonly city: string;
  readonly stateOrProvince: string;
  readonly countryCode: string;
}

export interface AddressValueView extends LocalityView {
  readonly contactName: string;
  readonly contactPhone: string;
  readonly line1: string;
  readonly line2: string | null;
  readonly postalCode: string;
  readonly instructions: string | null;
}

/** Locality plus postal code only, for a courier with an ended assignment. */
export interface RedactedAddressView extends LocalityView {
  readonly postalCode: string;
}

export interface PackageView {
  readonly description: string;
  readonly weightGrams: number;
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly declaredValueCents: number;
  readonly currency: string;
  readonly specialInstructions: string | null;
}

export interface ShipmentSummaryView {
  readonly id: string;
  readonly trackingNumber: string;
  readonly status: string;
  readonly serviceLevel: string;
  readonly package: { readonly description: string };
  readonly pickup: LocalityView;
  readonly delivery: LocalityView;
  readonly estimatedDeliveryAt: string | null;
  readonly currentCourier: AssignedCourierView | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ShipmentDetailView {
  readonly id: string;
  readonly trackingNumber: string;
  readonly status: string;
  readonly serviceLevel: string;
  readonly package: PackageView;
  readonly pickupAddress: AddressValueView | RedactedAddressView;
  readonly deliveryAddress: AddressValueView | RedactedAddressView;
  readonly currentCourier: AssignedCourierView | null;
  readonly estimatedDeliveryAt: string | null;
  readonly confirmedAt: string | null;
  readonly assignedAt: string | null;
  readonly pickedUpAt: string | null;
  readonly inTransitAt: string | null;
  readonly outForDeliveryAt: string | null;
  readonly deliveredAt: string | null;
  readonly cancelledAt: string | null;
  readonly deliveryFailedAt: string | null;
  readonly returnedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TimelineEventView {
  readonly sequence: number;
  readonly type: string;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly description: string;
  readonly reasonCode: string | null;
  readonly locationText: string | null;
  readonly visibility: string;
  readonly occurredAt: string;
}

export interface TrackingTimelineView {
  readonly shipment: ShipmentSummaryView;
  readonly events: readonly TimelineEventView[];
}

// --- Minimal persisted shapes the mappers consume ---------------------------

export interface AddressRecordLike {
  kind: string;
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

export interface CourierRecordForView {
  id: string;
  employeeCode: string;
  vehicleType: string;
  vehiclePlate: string | null;
  user: { firstName: string; lastName: string };
}

export interface ShipmentRecordLike {
  id: string;
  trackingNumber: string;
  status: string;
  serviceLevel: string;
  description: string;
  weightGrams: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  declaredValueCents: number;
  currency: string;
  specialInstructions: string | null;
  estimatedDeliveryAt: Date | null;
  confirmedAt: Date | null;
  assignedAt: Date | null;
  pickedUpAt: Date | null;
  inTransitAt: Date | null;
  outForDeliveryAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  deliveryFailedAt: Date | null;
  returnedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  addresses: AddressRecordLike[];
  currentCourier?: CourierRecordForView | null;
}

export interface EventRecordLike {
  sequence: number;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  description: string;
  reasonCode: string | null;
  locationText: string | null;
  visibility: string;
  occurredAt: Date;
}

// --- Mappers ---------------------------------------------------------------

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function toAssignedCourierView(
  courier: CourierRecordForView | null | undefined,
): AssignedCourierView | null {
  if (!courier) {
    return null;
  }
  return {
    id: courier.id,
    employeeCode: courier.employeeCode,
    firstName: courier.user.firstName,
    lastName: courier.user.lastName,
    vehicleType: courier.vehicleType,
    vehiclePlate: courier.vehiclePlate,
  };
}

function findAddress(shipment: ShipmentRecordLike, kind: string): AddressRecordLike {
  const address = shipment.addresses.find((candidate) => candidate.kind === kind);
  if (!address) {
    throw new Error(`shipment ${shipment.id} is missing its ${kind} address`);
  }
  return address;
}

export function toLocalityView(address: AddressRecordLike): LocalityView {
  return {
    city: address.city,
    stateOrProvince: address.stateOrProvince,
    countryCode: address.countryCode,
  };
}

export function toAddressValueView(address: AddressRecordLike): AddressValueView {
  return {
    contactName: address.contactName,
    contactPhone: address.contactPhone,
    line1: address.line1,
    line2: address.line2,
    city: address.city,
    stateOrProvince: address.stateOrProvince,
    postalCode: address.postalCode,
    countryCode: address.countryCode,
    instructions: address.instructions,
  };
}

/** Locality + postal code only (courier with an ended assignment, 5.2.10). */
export function toRedactedAddressView(address: AddressRecordLike): RedactedAddressView {
  return {
    city: address.city,
    stateOrProvince: address.stateOrProvince,
    postalCode: address.postalCode,
    countryCode: address.countryCode,
  };
}

export function toShipmentSummaryView(shipment: ShipmentRecordLike): ShipmentSummaryView {
  return {
    id: shipment.id,
    trackingNumber: shipment.trackingNumber,
    status: shipment.status,
    serviceLevel: shipment.serviceLevel,
    package: { description: shipment.description },
    pickup: toLocalityView(findAddress(shipment, 'PICKUP')),
    delivery: toLocalityView(findAddress(shipment, 'DELIVERY')),
    estimatedDeliveryAt: iso(shipment.estimatedDeliveryAt),
    currentCourier: toAssignedCourierView(shipment.currentCourier),
    version: shipment.version,
    createdAt: shipment.createdAt.toISOString(),
    updatedAt: shipment.updatedAt.toISOString(),
  };
}

/**
 * Detail view. `addressDisclosure` selects complete Address_Value objects for
 * the owner, active courier, and ADMIN, or locality-redacted objects for a
 * courier holding only an ended assignment (Requirement 5.2.10, 5.2.12).
 */
export function toShipmentDetailView(
  shipment: ShipmentRecordLike,
  addressDisclosure: 'FULL' | 'LOCALITY' = 'FULL',
): ShipmentDetailView {
  const pickup = findAddress(shipment, 'PICKUP');
  const delivery = findAddress(shipment, 'DELIVERY');
  const project = addressDisclosure === 'FULL' ? toAddressValueView : toRedactedAddressView;
  return {
    id: shipment.id,
    trackingNumber: shipment.trackingNumber,
    status: shipment.status,
    serviceLevel: shipment.serviceLevel,
    package: {
      description: shipment.description,
      weightGrams: shipment.weightGrams,
      lengthMm: shipment.lengthMm,
      widthMm: shipment.widthMm,
      heightMm: shipment.heightMm,
      declaredValueCents: shipment.declaredValueCents,
      currency: shipment.currency,
      specialInstructions: shipment.specialInstructions,
    },
    pickupAddress: project(pickup),
    deliveryAddress: project(delivery),
    currentCourier: toAssignedCourierView(shipment.currentCourier),
    estimatedDeliveryAt: iso(shipment.estimatedDeliveryAt),
    confirmedAt: iso(shipment.confirmedAt),
    assignedAt: iso(shipment.assignedAt),
    pickedUpAt: iso(shipment.pickedUpAt),
    inTransitAt: iso(shipment.inTransitAt),
    outForDeliveryAt: iso(shipment.outForDeliveryAt),
    deliveredAt: iso(shipment.deliveredAt),
    cancelledAt: iso(shipment.cancelledAt),
    deliveryFailedAt: iso(shipment.deliveryFailedAt),
    returnedAt: iso(shipment.returnedAt),
    version: shipment.version,
    createdAt: shipment.createdAt.toISOString(),
    updatedAt: shipment.updatedAt.toISOString(),
  };
}

export function toTimelineEventView(event: EventRecordLike): TimelineEventView {
  return {
    sequence: event.sequence,
    type: event.type,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    description: event.description,
    reasonCode: event.reasonCode,
    locationText: event.locationText,
    visibility: event.visibility,
    occurredAt: event.occurredAt.toISOString(),
  };
}

export function toTrackingTimelineView(
  shipment: ShipmentRecordLike,
  events: readonly EventRecordLike[],
): TrackingTimelineView {
  return {
    shipment: toShipmentSummaryView(shipment),
    events: events.map(toTimelineEventView),
  };
}
