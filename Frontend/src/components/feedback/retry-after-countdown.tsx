"use client";

import { useEffect, useState } from "react";

/**
 * Counts down the `Retry-After` seconds from a 429 RATE_LIMITED response
 * (Requirement 2.8). Calls `onElapsed` when it reaches zero. All mutable
 * work happens inside the effect; render stays pure. The parent remounts
 * this with a fresh `seconds` (via its own state) to restart the countdown.
 */
export function RetryAfterCountdown({
  seconds,
  onElapsed,
}: {
  seconds: number;
  onElapsed?: () => void;
}) {
  const [remaining, setRemaining] = useState(seconds);

  useEffect(() => {
    const endAt = Date.now() + seconds * 1000;
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) {
        clearInterval(id);
        onElapsed?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [seconds, onElapsed]);

  if (remaining <= 0) return null;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      Too many attempts. Try again in {remaining} second
      {remaining === 1 ? "" : "s"}.
    </p>
  );
}
