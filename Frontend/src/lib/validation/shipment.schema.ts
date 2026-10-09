import { z } from "zod";
import {
  phoneSchema,
  safeText,
  countryCodeSchema,
  currencySchema,
} from "./primitives";

/**
 * Shipment schemas (design.md §8.2). Mirror
 * src/shipments/dto/shipment.dto.ts exactly: every boundary matches the
 * backend's class-validator rules so a client-side pass implies the backend
 * will not reject for a boundary reason.
 */

export const SERVICE_LEVELS = ["STANDARD", "EXPRESS", "SAME_DAY"] as const;
export type ServiceLevel = (typeof SERVICE_LEVELS)[number];

export const SHIPMENT_STATUSES = [
  "CREATED",
  "CONFIRMED",
  "ASSIGNED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
  "DELIVERY_FAILED",
  "RETURNED",
] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/** Address_Value. line2/instructions are optional+nullable. */
export const addressValueSchema = z
  .object({
    contactName: safeText(1, 100),
    contactPhone: phoneSchema,
    line1: safeText(1, 200),
    line2: safeText(1, 200).nullable().optional(),
    city: safeText(1, 100),
    stateOrProvince: safeText(1, 100),
    postalCode: safeText(1, 20),
    countryCode: countryCodeSchema,
    instructions: safeText(1, 500).nullable().optional(),
  })
  .strict();

export type AddressValue = z.infer<typeof addressValueSchema>;

const intInRange = (min: number, max: number) =>
  z.number().int().min(min).max(max);

/** Package_Value. */
export const packageValueSchema = z
  .object({
    description: safeText(1, 500),
    weightGrams: intInRange(1, 100_000),
    lengthMm: intInRange(1, 3000),
    widthMm: intInRange(1, 3000),
    heightMm: intInRange(1, 3000),
    declaredValueCents: intInRange(0, 100_000_000),
    currency: currencySchema,
    specialInstructions: safeText(1, 500).nullable().optional(),
  })
  .strict();

export type PackageValue = z.infer<typeof packageValueSchema>;

/** Shipment_Create_Request: exactly these four fields. */
export const shipmentCreateRequestSchema = z
  .object({
    serviceLevel: z.enum(SERVICE_LEVELS),
    package: packageValueSchema,
    pickupAddress: addressValueSchema,
    deliveryAddress: addressValueSchema,
  })
  .strict();

export type ShipmentCreateRequest = z.infer<typeof shipmentCreateRequestSchema>;

/**
 * Shipment_Update_Request: version + a non-empty subset of the editable
 * fields. The `.refine` mirrors the backend's "at least one field present"
 * rule (Requirement 5.1.9).
 */
export const shipmentPatchRequestSchema = z
  .object({
    version: z.number().int().min(1),
    serviceLevel: z.enum(SERVICE_LEVELS).optional(),
    package: packageValueSchema.optional(),
    pickupAddress: addressValueSchema.optional(),
    deliveryAddress: addressValueSchema.optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.serviceLevel !== undefined ||
      v.package !== undefined ||
      v.pickupAddress !== undefined ||
      v.deliveryAddress !== undefined,
    { message: "Change at least one field" },
  );

export type ShipmentPatchRequest = z.infer<typeof shipmentPatchRequestSchema>;
