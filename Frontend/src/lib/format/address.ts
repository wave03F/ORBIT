import type {
  AddressValueView,
  RedactedAddressView,
} from "@/lib/shipments/types";

/**
 * Address disclosure rendering (design.md §11, Requirement 11). The ONLY
 * place address shape is interpreted. It keys off the presence of
 * `contactName` (shape, not role), so a cached full address can never leak
 * into a later locality-only render for the same shipment. Every shipment
 * detail component calls this rather than inspecting the raw object.
 */

export function isFullAddress(
  a: AddressValueView | RedactedAddressView,
): a is AddressValueView {
  return "contactName" in a;
}

export interface RenderedAddress {
  full: boolean;
  contactName?: string;
  contactPhone?: string;
  line1?: string;
  line2?: string | null;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  countryCode: string;
  instructions?: string | null;
}

export function renderAddress(
  a: AddressValueView | RedactedAddressView,
): RenderedAddress {
  const locality = {
    city: a.city,
    stateOrProvince: a.stateOrProvince,
    postalCode: a.postalCode,
    countryCode: a.countryCode,
  };
  if (isFullAddress(a)) {
    return {
      full: true,
      contactName: a.contactName,
      contactPhone: a.contactPhone,
      line1: a.line1,
      line2: a.line2,
      instructions: a.instructions,
      ...locality,
    };
  }
  return { full: false, ...locality };
}
