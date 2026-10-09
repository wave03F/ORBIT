import { z } from "zod";
import { canonicalUuidSchema, safeText } from "./primitives";

/**
 * Assignment schemas (design.md §8.2). Mirror
 * src/assignments/dto/assignment.dto.ts.
 */

export const assignRequestSchema = z
  .object({
    courierId: canonicalUuidSchema,
    version: z.number().int().min(1),
  })
  .strict();

export type AssignRequest = z.infer<typeof assignRequestSchema>;

export const reassignRequestSchema = z
  .object({
    courierId: canonicalUuidSchema,
    version: z.number().int().min(1),
    reason: safeText(1, 500),
  })
  .strict();

export type ReassignRequest = z.infer<typeof reassignRequestSchema>;
