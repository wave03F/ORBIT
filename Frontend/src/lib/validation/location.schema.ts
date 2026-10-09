import { z } from "zod";

/**
 * Location_Update_Request (mirrors src/locations/dto/location.dto.ts). Ranges
 * match the Courier_Location_Record exactly (Requirement 7.2.1).
 */
export const locationUpdateRequestSchema = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracyMeters: z.number().min(0).max(10_000),
    recordedAt: z.string(),
    headingDegrees: z.number().min(0).max(359.99).optional(),
    speedMetersPerSecond: z.number().min(0).max(100).optional(),
  })
  .strict();

export type LocationUpdateRequest = z.infer<typeof locationUpdateRequestSchema>;

/** Exact_Location_View (read shape). */
export interface ExactLocationView {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  headingDegrees: number | null;
  speedMetersPerSecond: number | null;
  recordedAt: string;
}
