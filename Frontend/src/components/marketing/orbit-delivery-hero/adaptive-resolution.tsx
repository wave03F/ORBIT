"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { chooseRenderQuality } from "./render-quality";

/**
 * Gradually adjusts the WebGL canvas's device-pixel-ratio to hold roughly
 * 48-57 FPS, within a quality-tier-appropriate [min, max] band. Runs only
 * while `active` (the scene is visible and not reduced-motion).
 */
export function AdaptiveResolution({ active }: { active: boolean }) {
  const setDpr = useThree((state) => state.setDpr);
  const quality = chooseRenderQuality();
  const maximum = Math.min(
    (typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1,
    quality === "low" ? 1.25 : 2,
  );
  const minimum = Math.min(maximum, quality === "low" ? 1 : 1.25);
  const sample = useRef({ warmup: 3, time: 0, frames: 0, goodWindows: 0, dpr: maximum });

  useEffect(() => {
    sample.current.warmup = 3;
    sample.current.time = 0;
    sample.current.frames = 0;
    sample.current.goodWindows = 0;
  }, [active]);

  useFrame((state, delta) => {
    const s = sample.current;
    if (!active || delta <= 0) return;
    if (s.warmup > 0) {
      s.warmup -= Math.min(delta, 0.1);
      return;
    }
    if (delta > 0.12) {
      s.time = 0;
      s.frames = 0;
      return;
    }
    s.time += delta;
    s.frames++;
    if (s.time < 2) return;

    const frameTime = s.time / s.frames;
    s.dpr = state.viewport.dpr;
    let next = s.dpr;
    if (frameTime > 1 / 48) {
      next = Math.max(minimum, s.dpr - 0.25);
      s.goodWindows = 0;
    } else if (frameTime < 1 / 57) {
      if (++s.goodWindows >= 4) {
        next = Math.min(maximum, s.dpr + 0.25);
        s.goodWindows = 0;
      }
    } else {
      s.goodWindows = 0;
    }
    s.time = 0;
    s.frames = 0;
    if (next !== s.dpr) {
      s.dpr = next;
      setDpr(next);
      s.warmup = 1;
    }
  });

  return null;
}
