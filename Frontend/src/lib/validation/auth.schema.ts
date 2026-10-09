import { z } from "zod";
import {
  emailSchema,
  strongPasswordSchema,
  phoneSchema,
  safeText,
} from "./primitives";

/**
 * Auth request schemas (design.md §8.2, Requirement 2.1–2.2). Each mirrors
 * the exact field allowlist of the backend DTO. The global ValidationPipe
 * runs with whitelist + forbidNonWhitelisted, so any extra field is a 400 —
 * these schemas use `.strict()` to reject the same extras client-side.
 *
 * Mirrored from:
 *   - src/auth/dto/register-request.dto.ts
 *   - src/auth/dto/login-request.dto.ts
 *   - src/auth/dto/password-change-request.dto.ts
 */

export const registerRequestSchema = z
  .object({
    email: emailSchema,
    password: strongPasswordSchema,
    firstName: safeText(1, 100),
    lastName: safeText(1, 100),
    phone: phoneSchema,
    // Optional; when present must be a non-empty, ≤150-char name.
    companyName: safeText(1, 150).optional(),
  })
  .strict();

export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/** Login password is only "non-empty, ≤72" — never the Strong_Password rule. */
export const loginRequestSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(72),
  })
  .strict();

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const passwordChangeRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(72),
    newPassword: strongPasswordSchema,
  })
  .strict();

export type PasswordChangeRequest = z.infer<typeof passwordChangeRequestSchema>;
