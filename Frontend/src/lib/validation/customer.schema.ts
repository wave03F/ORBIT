import { z } from "zod";
import { safeText } from "./primitives";

/**
 * Customer_Update (mirrors src/customers/dto/customer.dto.ts). `companyName`
 * must be PRESENT — either a 1–150 char name or null. It is deliberately not
 * `.optional()`: omitting it is a 400 (Requirement 4.2.3, design.md §8.2).
 */
export const customerUpdateSchema = z
  .object({
    companyName: safeText(1, 150).nullable(),
  })
  .strict();

export type CustomerUpdate = z.infer<typeof customerUpdateSchema>;
