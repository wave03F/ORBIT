import { z } from "zod";

/**
 * Admin schemas (design.md §8.2). Mirror src/admin/dto/admin.dto.ts and
 * src/analytics/dto/analytics.dto.ts.
 */

export const ANALYTICS_BUCKETS = ["day", "week", "month"] as const;
export type AnalyticsBucket = (typeof ANALYTICS_BUCKETS)[number];

export const MAX_INTERVAL_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

/** User status toggle: exactly { isActive: boolean }. */
export const userStatusRequestSchema = z
  .object({ isActive: z.boolean() })
  .strict();

export type UserStatusRequest = z.infer<typeof userStatusRequestSchema>;

/**
 * Analytics query: from/to/timezone (+ bucket for shipments). The interval
 * ≤366-day rule is enforced here (Requirement 9.2.6). from must precede to.
 */
export const analyticsQuerySchema = z
  .object({
    from: z.string().optional(),
    to: z.string().optional(),
    timezone: z.string().max(64).optional(),
    bucket: z.enum(ANALYTICS_BUCKETS).optional(),
  })
  .strict()
  .refine(
    (q) => {
      if (!q.from || !q.to) return true;
      const from = new Date(q.from).getTime();
      const to = new Date(q.to).getTime();
      if (Number.isNaN(from) || Number.isNaN(to)) return true; // format checked elsewhere
      return from < to;
    },
    { message: "from must be earlier than to", path: ["from"] },
  )
  .refine(
    (q) => {
      if (!q.from || !q.to) return true;
      const from = new Date(q.from).getTime();
      const to = new Date(q.to).getTime();
      if (Number.isNaN(from) || Number.isNaN(to)) return true;
      return to - from <= MAX_INTERVAL_DAYS * DAY_MS;
    },
    { message: `interval must not exceed ${MAX_INTERVAL_DAYS} days`, path: ["from"] },
  );

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
