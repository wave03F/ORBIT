import type { AnalyticsBucket } from './dto/analytics.dto';

/**
 * Local calendar bucket generation (Requirements 9.2.12–9.2.13). A day bucket
 * starts at local 00:00, a week bucket at local Monday 00:00, and a month bucket
 * at local 00:00 on calendar day 1. Boundaries are returned as UTC instants.
 *
 * Offsets are derived from the runtime time-zone database through
 * `Intl.DateTimeFormat`, so daylight-saving transitions are handled without a
 * dependency.
 */

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Read an instant's wall-clock parts in the requested zone. */
export function localParts(instant: Date, timezone: string): LocalParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = formatter.formatToParts(instant);
  const value = (type: string): number => {
    const found = parts.find((part) => part.type === type);
    return found ? Number.parseInt(found.value, 10) : 0;
  };
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** The zone's UTC offset in milliseconds at the supplied instant. */
function offsetMs(instant: Date, timezone: string): number {
  const parts = localParts(instant, timezone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - instant.getTime();
}

/**
 * Convert a local wall-clock time in the zone to the matching UTC instant.
 * Two passes converge on the correct offset across a DST transition.
 */
export function localToUtc(timezone: string, year: number, month: number, day: number): Date {
  const naive = Date.UTC(year, month - 1, day, 0, 0, 0);
  let instant = new Date(naive - offsetMs(new Date(naive), timezone));
  // Re-derive the offset at the candidate instant and correct once.
  const corrected = new Date(naive - offsetMs(instant, timezone));
  instant = corrected;
  return instant;
}

/** The local calendar start of the bucket containing the instant. */
export function bucketStartFor(instant: Date, timezone: string, bucket: AnalyticsBucket): Date {
  const parts = localParts(instant, timezone);
  if (bucket === 'month') {
    return localToUtc(timezone, parts.year, parts.month, 1);
  }
  if (bucket === 'week') {
    const dayStart = localToUtc(timezone, parts.year, parts.month, parts.day);
    // Monday is day 1; shift back to the local Monday 00:00.
    const weekday = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
    }).format(instant);
    const index = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekday);
    const back = index < 0 ? 0 : index;
    const shifted = new Date(dayStart.getTime() - back * 24 * 60 * 60 * 1000);
    const shiftedParts = localParts(shifted, timezone);
    return localToUtc(timezone, shiftedParts.year, shiftedParts.month, shiftedParts.day);
  }
  return localToUtc(timezone, parts.year, parts.month, parts.day);
}

/** The next bucket start after the supplied bucket start. */
export function nextBucketStart(start: Date, timezone: string, bucket: AnalyticsBucket): Date {
  const parts = localParts(start, timezone);
  if (bucket === 'month') {
    const month = parts.month === 12 ? 1 : parts.month + 1;
    const year = parts.month === 12 ? parts.year + 1 : parts.year;
    return localToUtc(timezone, year, month, 1);
  }
  const days = bucket === 'week' ? 7 : 1;
  // Advance by calendar days so a DST shift does not drift the local midnight.
  const approximate = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  const approxParts = localParts(approximate, timezone);
  return localToUtc(timezone, approxParts.year, approxParts.month, approxParts.day);
}

/**
 * Every bucket start intersecting the half-open interval, ascending
 * (Requirement 9.2.13). The first bucket may begin before `from`.
 */
export function generateBuckets(
  from: Date,
  to: Date,
  timezone: string,
  bucket: AnalyticsBucket,
): Date[] {
  const starts: Date[] = [];
  let cursor = bucketStartFor(from, timezone, bucket);
  // Guard against a pathological non-advancing cursor.
  let guard = 0;
  while (cursor.getTime() < to.getTime() && guard < 5000) {
    starts.push(cursor);
    const next = nextBucketStart(cursor, timezone, bucket);
    if (next.getTime() <= cursor.getTime()) {
      break;
    }
    cursor = next;
    guard += 1;
  }
  return starts;
}

/** Bucket window clipped to the analytics interval. */
export function clippedWindow(
  start: Date,
  end: Date,
  from: Date,
  to: Date,
): { windowStart: Date; windowEnd: Date } {
  return {
    windowStart: new Date(Math.max(start.getTime(), from.getTime())),
    windowEnd: new Date(Math.min(end.getTime(), to.getTime())),
  };
}
