import {
  isRecognizedTimezone,
  MAX_INTERVAL_DAYS,
  resolveAnalyticsQuery,
  roundHalfUpHundredth,
  STATUS_TIMESTAMP_FIELD,
  withinInterval,
} from './dto/analytics.dto';
import {
  bucketStartFor,
  generateBuckets,
  localParts,
  nextBucketStart,
  clippedWindow,
} from './bucket.util';

const RECEIVED = new Date('2026-06-15T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

describe('resolveAnalyticsQuery', () => {
  it('defaults to receipt time, thirty elapsed days, UTC, and day bucket', () => {
    const resolved = resolveAnalyticsQuery({}, RECEIVED);
    expect(resolved.to).toEqual(RECEIVED);
    expect(resolved.from).toEqual(new Date(RECEIVED.getTime() - 30 * DAY_MS));
    expect(resolved.timezone).toBe('UTC');
    expect(resolved.bucket).toBe('day');
  });

  it('accepts supplied values', () => {
    const resolved = resolveAnalyticsQuery(
      {
        from: '2026-01-01T00:00:00Z',
        to: '2026-02-01T00:00:00Z',
        timezone: 'America/Chicago',
        bucket: 'week',
      },
      RECEIVED,
    );
    expect(resolved.from.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(resolved.timezone).toBe('America/Chicago');
    expect(resolved.bucket).toBe('week');
  });

  it('rejects from equal to or later than to', () => {
    expect(() =>
      resolveAnalyticsQuery({ from: '2026-01-01T00:00:00Z', to: '2026-01-01T00:00:00Z' }, RECEIVED),
    ).toThrow();
    expect(() =>
      resolveAnalyticsQuery({ from: '2026-02-01T00:00:00Z', to: '2026-01-01T00:00:00Z' }, RECEIVED),
    ).toThrow();
  });

  it('accepts exactly 366 days and rejects one millisecond more', () => {
    const to = new Date('2027-01-01T00:00:00.000Z');
    const exact = new Date(to.getTime() - MAX_INTERVAL_DAYS * DAY_MS);
    expect(
      resolveAnalyticsQuery({ from: exact.toISOString(), to: to.toISOString() }, RECEIVED).from,
    ).toEqual(exact);
    const tooLong = new Date(to.getTime() - MAX_INTERVAL_DAYS * DAY_MS - 1000);
    expect(() =>
      resolveAnalyticsQuery({ from: tooLong.toISOString(), to: to.toISOString() }, RECEIVED),
    ).toThrow();
  });

  it('rejects an unrecognized timezone and a malformed timestamp', () => {
    expect(() => resolveAnalyticsQuery({ timezone: 'Mars/Olympus' }, RECEIVED)).toThrow();
    expect(() => resolveAnalyticsQuery({ from: 'not-a-date' }, RECEIVED)).toThrow();
    expect(() => resolveAnalyticsQuery({ to: 'not-a-date' }, RECEIVED)).toThrow();
  });
});

describe('isRecognizedTimezone', () => {
  it('accepts database names and rejects nonsense', () => {
    expect(isRecognizedTimezone('UTC')).toBe(true);
    expect(isRecognizedTimezone('Asia/Bangkok')).toBe(true);
    expect(isRecognizedTimezone('Nowhere/Nothing')).toBe(false);
  });
});

describe('withinInterval', () => {
  const from = new Date('2026-01-01T00:00:00Z');
  const to = new Date('2026-02-01T00:00:00Z');

  it('includes the lower bound and excludes the upper bound', () => {
    expect(withinInterval(from, from, to)).toBe(true);
    expect(withinInterval(to, from, to)).toBe(false);
    expect(withinInterval(new Date('2026-01-15T00:00:00Z'), from, to)).toBe(true);
    expect(withinInterval(new Date('2025-12-31T23:59:59Z'), from, to)).toBe(false);
  });
});

describe('roundHalfUpHundredth', () => {
  it.each([
    [1.234, 1.23],
    [1.235, 1.24],
    [1.0049, 1],
    [2.675, 2.68],
    [0, 0],
    [10, 10],
    [59.999, 60],
  ])('rounds %s to %s', (input, expected) => {
    expect(roundHalfUpHundredth(input)).toBe(expected);
  });
});

describe('STATUS_TIMESTAMP_FIELD', () => {
  it('maps every status to its lifecycle column', () => {
    expect(STATUS_TIMESTAMP_FIELD.CREATED).toBe('createdAt');
    expect(STATUS_TIMESTAMP_FIELD.OUT_FOR_DELIVERY).toBe('outForDeliveryAt');
    expect(STATUS_TIMESTAMP_FIELD.RETURNED).toBe('returnedAt');
    expect(Object.keys(STATUS_TIMESTAMP_FIELD)).toHaveLength(10);
  });
});

describe('localParts', () => {
  it('reads wall-clock parts in the requested zone', () => {
    const parts = localParts(new Date('2026-06-15T12:00:00Z'), 'Asia/Bangkok');
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(6);
    expect(parts.day).toBe(15);
    expect(parts.hour).toBe(19);
  });
});

describe('bucketStartFor', () => {
  it('finds local midnight for a day bucket', () => {
    const start = bucketStartFor(new Date('2026-06-15T12:00:00Z'), 'Asia/Bangkok', 'day');
    expect(localParts(start, 'Asia/Bangkok')).toMatchObject({ day: 15, hour: 0, minute: 0 });
  });

  it('finds the local Monday for a week bucket', () => {
    // 2026-06-15 is a Monday; 2026-06-18 is a Thursday.
    const monday = bucketStartFor(new Date('2026-06-18T12:00:00Z'), 'UTC', 'week');
    expect(monday.toISOString()).toBe('2026-06-15T00:00:00.000Z');
  });

  it('finds the first local day for a month bucket', () => {
    const start = bucketStartFor(new Date('2026-06-18T12:00:00Z'), 'UTC', 'month');
    expect(start.toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });
});

describe('nextBucketStart', () => {
  it('advances a day, a week, and a month', () => {
    const day = nextBucketStart(new Date('2026-06-15T00:00:00Z'), 'UTC', 'day');
    expect(day.toISOString()).toBe('2026-06-16T00:00:00.000Z');
    const week = nextBucketStart(new Date('2026-06-15T00:00:00Z'), 'UTC', 'week');
    expect(week.toISOString()).toBe('2026-06-22T00:00:00.000Z');
    const month = nextBucketStart(new Date('2026-06-01T00:00:00Z'), 'UTC', 'month');
    expect(month.toISOString()).toBe('2026-07-01T00:00:00.000Z');
  });

  it('rolls a December month bucket into the next year', () => {
    const next = nextBucketStart(new Date('2026-12-01T00:00:00Z'), 'UTC', 'month');
    expect(next.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('generateBuckets', () => {
  it('produces every day bucket intersecting the interval in ascending order', () => {
    const buckets = generateBuckets(
      new Date('2026-06-15T06:00:00Z'),
      new Date('2026-06-18T06:00:00Z'),
      'UTC',
      'day',
    );
    expect(buckets.map((b) => b.toISOString())).toEqual([
      '2026-06-15T00:00:00.000Z',
      '2026-06-16T00:00:00.000Z',
      '2026-06-17T00:00:00.000Z',
      '2026-06-18T00:00:00.000Z',
    ]);
  });

  it('keeps local midnight across a daylight-saving transition', () => {
    // US DST starts 2026-03-08 in America/Chicago.
    const buckets = generateBuckets(
      new Date('2026-03-07T06:00:00Z'),
      new Date('2026-03-10T06:00:00Z'),
      'America/Chicago',
      'day',
    );
    for (const bucket of buckets) {
      expect(localParts(bucket, 'America/Chicago').hour).toBe(0);
    }
    expect(buckets.length).toBeGreaterThanOrEqual(3);
  });

  it('returns a single month bucket for an interval inside one month', () => {
    const buckets = generateBuckets(
      new Date('2026-06-10T00:00:00Z'),
      new Date('2026-06-20T00:00:00Z'),
      'UTC',
      'month',
    );
    expect(buckets).toHaveLength(1);
    expect(buckets[0]?.toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });

  it('returns no bucket for an inverted interval', () => {
    const buckets = generateBuckets(
      new Date('2026-06-20T00:00:00Z'),
      new Date('2026-06-10T00:00:00Z'),
      'UTC',
      'day',
    );
    expect(buckets).toHaveLength(0);
  });
});

describe('clippedWindow', () => {
  it('clips a bucket to the analytics interval', () => {
    const { windowStart, windowEnd } = clippedWindow(
      new Date('2026-06-15T00:00:00Z'),
      new Date('2026-06-16T00:00:00Z'),
      new Date('2026-06-15T06:00:00Z'),
      new Date('2026-06-15T18:00:00Z'),
    );
    expect(windowStart.toISOString()).toBe('2026-06-15T06:00:00.000Z');
    expect(windowEnd.toISOString()).toBe('2026-06-15T18:00:00.000Z');
  });

  it('leaves an interior bucket untouched', () => {
    const { windowStart, windowEnd } = clippedWindow(
      new Date('2026-06-16T00:00:00Z'),
      new Date('2026-06-17T00:00:00Z'),
      new Date('2026-06-15T00:00:00Z'),
      new Date('2026-06-20T00:00:00Z'),
    );
    expect(windowStart.toISOString()).toBe('2026-06-16T00:00:00.000Z');
    expect(windowEnd.toISOString()).toBe('2026-06-17T00:00:00.000Z');
  });
});
