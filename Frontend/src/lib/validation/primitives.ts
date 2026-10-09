import { z } from "zod";

/**
 * Validation primitives (design.md §8.1, Requirement 19.3). Each mirrors a
 * backend `class-validator` boundary exactly so a client-side pass implies
 * the backend will not reject the request for a boundary reason. Verified
 * against:
 *   - src/auth/dto/*.dto.ts (email trimLower + max 254; password NOT trimmed)
 *   - src/common/validation/strong-password.validator.ts (8–72, 4 classes)
 *   - src/common/validation/safe-text.validator.ts (control-char rejection)
 */

export const emailSchema = z.string().trim().toLowerCase().max(254).email();

/**
 * Strong_Password: 8–72 chars with an uppercase, lowercase, digit, and a
 * non-alphanumeric character. NOT trimmed — backend treats password
 * whitespace as significant.
 */
export const strongPasswordSchema = z
  .string()
  .min(8)
  .max(72)
  .regex(/[A-Z]/, "Must include an uppercase letter")
  .regex(/[a-z]/, "Must include a lowercase letter")
  .regex(/[0-9]/, "Must include a digit")
  .regex(/[^A-Za-z0-9]/, "Must include a non-alphanumeric character");

/** E.164 phone, trimmed. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{7,14}$/, "Must be a valid E.164 phone number");

/**
 * C0 controls except LF/CR/Tab, U+007F, and C1 controls (U+0080–U+009F) are
 * rejected; all other Unicode text is accepted. Verified against
 * src/common/validation/safe-text.validator.ts.
 */
const PROHIBITED_CONTROL =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

export const safeText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((v) => !PROHIBITED_CONTROL.test(v), {
      message: "Contains a prohibited control character",
    });

export const canonicalUuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    "Must be a canonical UUID",
  );

export const trackingNumberSchema = z
  .string()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^ORB-[A-Z0-9]{12}$/.test(v), "Must be a valid tracking number");

export const employeeCodeSchema = z
  .string()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^ORB-C-[A-Z0-9]{6}$/.test(v), "Must be a valid employee code");

export const countryCodeSchema = z
  .string()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z]{2}$/.test(v), "Must be a 2-letter country code");

export const currencySchema = z
  .string()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z]{3}$/.test(v), "Must be a 3-letter currency code");
