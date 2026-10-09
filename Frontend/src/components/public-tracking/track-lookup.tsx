"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Tracking-number lookup form for the `/track` landing. Navigates to
 * `/track/[trackingNumber]` on submit; the detail page handles found /
 * not-found uniformly.
 */
export function TrackLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");

  return (
    <div className="space-y-6">
      <Link
        href="/"
        className="text-sm text-indigo-600 underline-offset-4 hover:underline dark:text-indigo-300"
      >
        ← Orbit Delivery
      </Link>
      <div className="space-y-2">
        <p className="text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
          Good things, on their way
        </p>
        <h1 className="text-4xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">
          Track a{" "}
          <em className="font-serif not-italic text-brand">shipment</em>
        </h1>
        <p className="text-slate-500 dark:text-slate-400">
          Enter your tracking number to see its status in real time. No account
          needed.
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const next = value.trim();
          if (next) router.push(`/track/${encodeURIComponent(next)}`);
        }}
        className="flex items-end gap-2"
      >
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="trackingNumber">Tracking number</Label>
          <Input
            id="trackingNumber"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="ORB-XXXXXXXXXXXX"
            autoFocus
          />
        </div>
        <button
          type="submit"
          className="inline-flex min-h-10 items-center justify-center rounded-full bg-brand px-7 text-sm font-medium text-indigo-950 transition-colors hover:bg-brand-hover"
        >
          Track
        </button>
      </form>
    </div>
  );
}
