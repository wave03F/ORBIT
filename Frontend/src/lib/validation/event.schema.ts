import { z } from "zod";
import { safeText } from "./primitives";

/**
 * Manual_Event_Request (mirrors src/events/dto/event.dto.ts). Exactly type +
 * description + visibility, with optional locationText and occurredAt. The
 * occurredAt window (-24h / +5min from submit time) is validated here so the
 * client never offers an out-of-window value (Requirement 6.1.6–6.1.7).
 */

export const MANUAL_EVENT_TYPES = ["NOTE", "EXCEPTION"] as const;
export type ManualEventType = (typeof MANUAL_EVENT_TYPES)[number];

export const EVENT_VISIBILITIES = ["PUBLIC", "INTERNAL"] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

const WINDOW_PAST_MS = 24 * 60 * 60 * 1000;
const WINDOW_FUTURE_MS = 5 * 60 * 1000;

export const manualEventRequestSchema = z
  .object({
    type: z.enum(MANUAL_EVENT_TYPES),
    description: safeText(1, 500),
    visibility: z.enum(EVENT_VISIBILITIES),
    locationText: safeText(1, 200).optional(),
    occurredAt: z
      .string()
      .optional()
      .refine(
        (v) => {
          if (!v) return true;
          const t = new Date(v).getTime();
          if (Number.isNaN(t)) return false;
          const now = Date.now();
          return t >= now - WINDOW_PAST_MS && t <= now + WINDOW_FUTURE_MS;
        },
        { message: "occurredAt must be within the last 24h and next 5 minutes" },
      ),
  })
  .strict();

export type ManualEventRequest = z.infer<typeof manualEventRequestSchema>;
