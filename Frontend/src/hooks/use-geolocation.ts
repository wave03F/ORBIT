"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface GeolocationReading {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  headingDegrees?: number;
  speedMetersPerSecond?: number;
  /** RFC 3339 timestamp set at read time (Requirement 7.11). */
  recordedAt: string;
}

export interface UseGeolocationResult {
  sharing: boolean;
  error: string | null;
  start: () => void;
  stop: () => void;
}

/**
 * Watches the device geolocation while sharing is active (Requirement
 * 7.9–7.11). Permission is requested only on activation; readings are
 * delivered no more often than `minIntervalMs` (≥1s) with `recordedAt` set at
 * read time; watching stops on `stop()` or unmount (stop-on-navigate).
 */
export function useGeolocation(
  onReading: (reading: GeolocationReading) => void,
  minIntervalMs = 1000,
): UseGeolocationResult {
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastSentRef = useRef<number>(0);
  const onReadingRef = useRef(onReading);
  useEffect(() => {
    onReadingRef.current = onReading;
  }, [onReading]);

  const stop = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setSharing(false);
  }, []);

  const start = useCallback(() => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Geolocation is not available on this device.");
      return;
    }
    if (watchIdRef.current !== null) return;
    setSharing(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastSentRef.current < minIntervalMs) return;
        lastSentRef.current = now;
        const c = position.coords;
        const reading: GeolocationReading = {
          latitude: c.latitude,
          longitude: c.longitude,
          accuracyMeters: c.accuracy,
          recordedAt: new Date().toISOString(),
        };
        if (c.heading != null && !Number.isNaN(c.heading)) {
          reading.headingDegrees = Math.min(359.99, Math.max(0, c.heading));
        }
        if (c.speed != null && !Number.isNaN(c.speed)) {
          reading.speedMetersPerSecond = Math.min(100, Math.max(0, c.speed));
        }
        onReadingRef.current(reading);
      },
      (err) => {
        setError(
          err.code === err.PERMISSION_DENIED
            ? "Location permission was denied."
            : "Couldn't read your location.",
        );
        stop();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  }, [minIntervalMs, stop]);

  // Stop on unmount (stop-on-navigate, Requirement 7.13).
  useEffect(() => stop, [stop]);

  return { sharing, error, start, stop };
}
