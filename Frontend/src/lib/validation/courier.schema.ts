import { z } from "zod";
import {
  emailSchema,
  strongPasswordSchema,
  phoneSchema,
  safeText,
  employeeCodeSchema,
} from "./primitives";

/**
 * Courier schemas (design.md §8.2). Mirror src/couriers/dto/courier.dto.ts.
 */

export const VEHICLE_TYPES = [
  "BICYCLE",
  "MOTORCYCLE",
  "CAR",
  "VAN",
  "TRUCK",
] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

const vehiclePlate = z
  .string()
  .trim()
  .toUpperCase()
  .min(2)
  .max(20);

/** Availability toggle: exactly { isAvailable: boolean }. */
export const courierAvailabilitySchema = z
  .object({ isAvailable: z.boolean() })
  .strict();

export type CourierAvailability = z.infer<typeof courierAvailabilitySchema>;

/** Courier_Create_Request (ADMIN); employeeCode + vehicleType added here. */
export const courierCreateRequestSchema = z
  .object({
    email: emailSchema,
    password: strongPasswordSchema,
    firstName: safeText(1, 100),
    lastName: safeText(1, 100),
    phone: phoneSchema,
    employeeCode: employeeCodeSchema,
    vehicleType: z.enum(VEHICLE_TYPES),
    vehiclePlate: vehiclePlate.optional(),
  })
  .strict();

export type CourierCreateRequest = z.infer<typeof courierCreateRequestSchema>;

/** Courier_Update_Request (ADMIN): ≥1 of employeeCode/vehicleType/vehiclePlate. */
export const courierUpdateRequestSchema = z
  .object({
    employeeCode: employeeCodeSchema.optional(),
    vehicleType: z.enum(VEHICLE_TYPES).optional(),
    vehiclePlate: vehiclePlate.optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.employeeCode !== undefined ||
      v.vehicleType !== undefined ||
      v.vehiclePlate !== undefined,
    { message: "Change at least one field" },
  );

export type CourierUpdateRequest = z.infer<typeof courierUpdateRequestSchema>;
