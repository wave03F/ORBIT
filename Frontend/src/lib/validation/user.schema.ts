import { z } from "zod";
import { phoneSchema, safeText } from "./primitives";

/**
 * User_Profile_Update (mirrors src/users/dto/user-profile-update.dto.ts):
 * any non-empty subset of firstName/lastName/phone. The backend enforces
 * "at least one field"; this `.refine` mirrors that so an empty submit is
 * caught client-side (Requirement 4.1).
 */
export const userProfileUpdateSchema = z
  .object({
    firstName: safeText(1, 100).optional(),
    lastName: safeText(1, 100).optional(),
    phone: phoneSchema.optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.firstName !== undefined ||
      v.lastName !== undefined ||
      v.phone !== undefined,
    { message: "Update at least one field" },
  );

export type UserProfileUpdate = z.infer<typeof userProfileUpdateSchema>;
